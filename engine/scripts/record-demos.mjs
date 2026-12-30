#!/usr/bin/env node
/**
 * Record a talk's live demos, one video for each demo scene, by driving a real browser over them.
 *
 *   npm run demos:record                     every demo scene that has a script
 *   npm run demos:record -- demo-1,demo-2    only these
 *
 *   --url http://localhost:5173   record a talk that is already running, not one started by setup.ts
 *   --allow-remote                let --url be another computer (recording changes what is in the demo)
 *   --crf 20                      smaller and softer; the default is 18, and lower is sharper
 *   --keep <folder>               keep the frames that were caught
 *
 * What to do in each scene comes from the talk: `presentation/recordings/<scene id>.ts`, and
 * `setup.ts` there for how to start a copy of the talk. See "Demo modes" in the engine's README. It
 * needs Playwright and ffmpeg on the computer that records, and nowhere else; see capture.mjs.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { arrange, capture, drawBezel, encode, findEncoder, findPlaywright, firstFrame, launchBrowser, STAGE } from './capture.mjs';
import { demoScenes, fingerprint, megabytes, readVideos, recordedModes, recordingFile, recordingFor, sha, videoDir, writeVideos } from './demos.mjs';
import { withTalk } from './scenes.mjs';

const args = process.argv.slice(2);
const TAKES_VALUE = new Set(['--url', '--crf', '--keep']);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const wanted = args.filter((arg, i) => !arg.startsWith('--') && !TAKES_VALUE.has(args[i - 1])).flatMap((arg) => arg.split(',')).filter(Boolean);
const crf = Number(option('--crf') ?? 18);
const folder = resolve(process.cwd());

function local(url) {
  if (args.includes('--allow-remote') || ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) return url;
  throw new Error(`${url} is not this computer. Recording drives the demo and changes what is in it, so use a copy of your own, or add --allow-remote.`);
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** A dot where each click or tap lands, so viewers can see it. Runs in the page. */
function showTaps() {
  window.addEventListener('pointerdown', (event) => {
    const dot = document.createElement('div');
    dot.style.cssText = `position:fixed;left:${event.clientX}px;top:${event.clientY}px;width:44px;height:44px;margin:-22px;border-radius:50%;background:rgb(255 182 39 / 0.55);border:3px solid #ffb627;box-sizing:border-box;pointer-events:none;z-index:2147483647`;
    document.documentElement.append(dot);
    dot.animate([{ transform: 'scale(0.5)', opacity: 1 }, { transform: 'scale(1)', opacity: 1, offset: 0.4 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 700 }).onfinish = () => dot.remove();
  }, { capture: true });
}

/** Lay a phone's page out at its own width but draw it as large as it will be shown, so it is sharp. Runs in the page. */
function drawLarger(width) {
  const set = () => {
    const meta = document.querySelector('meta[name="viewport"]');
    if (meta && meta.content !== `width=${width}`) meta.content = `width=${width}`;
  };
  new MutationObserver(set).observe(document, { childList: true, subtree: true });
}

async function record(id, { cuts, recording, mode, setup, browser, ffmpeg, work }) {
  const running = option('--url') ? { url: local(option('--url')), stageKey: process.env.TALK_STAGE_KEY, stop: () => undefined }
    : setup ? await setup.start({ scene: id })
      : { url: 'http://localhost:5173', stageKey: process.env.TALK_STAGE_KEY, stop: () => undefined };
  const contexts = [];
  const problems = [];
  const open = async (options) => {
    const context = await browser.newContext({ reducedMotion: 'no-preference', ...options });
    contexts.push(context);
    await context.addInitScript(showTaps);
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    return page;
  };
  try {
    const url = local(running.url).replace(/\/$/, '');
    const stage = await open({ viewport: STAGE, deviceScaleFactor: 1 });
    // With ?solo nobody is taken to follow this stage, and it keeps to the mode it is given.
    const query = new URLSearchParams({ solo: '1', mode, talk: cuts[0], ...(running.stageKey ? { 'stage-key': running.stageKey } : {}) });
    const step = recording.step ?? 0;
    await stage.goto(`${url}/?${query}#/${id}/${step}`);
    await stage.waitForFunction(() => Array.isArray(window.__deck));
    // The slide's number and the talk's address are drawn over the video when it plays, so they must not be in it.
    await stage.addStyleTag({ content: '.progress, .talk-url { visibility: hidden !important; }' });
    if (!(await stage.evaluate(() => window.location.hash)).startsWith(`#/${id}/`)) throw new Error('The stage would not go to the scene. It has to be a presenter\'s: give the stage key, from setup.ts or in TALK_STAGE_KEY.');
    await stage.evaluate(() => Promise.all([...document.fonts].map((font) => font.load())).then(() => undefined));

    const post = async (path, body = {}) => {
      const response = await stage.request.post(`${url}${path}`, { data: body });
      if (!response.ok()) throw new Error(`${path} answered ${response.status()}: ${(await response.text()).slice(0, 200)}`);
      return response.json().catch(() => null);
    };
    // The demo's server may only allow what the mode does.
    const told = await stage.request.post(`${url}/api/remote/mode`, { data: { mode } });
    if (!told.ok() && told.status() !== 404) throw new Error(`The server would not change to the "${mode}" mode (${told.status()}).`);

    const layout = arrange(recording.view);
    let view;
    if (layout) {
      const { width, box } = layout;
      view = await open({ viewport: { width: box.w, height: box.h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      await view.context().addInitScript(drawLarger, width);
      await view.goto(`${url}${recording.view.path}`);
    }
    const switches = [];
    const showView = (shown) => { switches.push({ shown, at: Date.now() }); };
    const context = { stage, view, url, post, pause, showView, open: async (path) => { const page = await open({}); await page.goto(`${url}${path}`); return page; } };
    await recording.prepare?.(context);
    await pause(500);

    const [onStage, onView] = await Promise.all([capture(stage, STAGE, join(work, 'stage')), view ? capture(view, { width: layout.box.w, height: layout.box.h }, join(work, 'view')) : null]);
    const start = Date.now();
    await recording.run(context);
    await pause(recording.hold ?? 1500);
    const end = Date.now();
    await Promise.all([onStage.stop(), onView?.stop()]);

    const bezelPath = join(work, 'bezel.png');
    if (layout) await drawBezel(browser, layout, bezelPath);
    const backdrop = await stage.evaluate(() => `0x${(getComputedStyle(document.querySelector('.stage')).backgroundColor.match(/\d+/g) ?? [5, 8, 15]).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`);
    const made = join(work, `${id}.mp4`);
    const poster = join(work, `${id}.jpg`);
    await encode(ffmpeg, { stage: onStage.frames, view: onView?.frames, layout, bezelPath, switches, start, end, backdrop, crf, output: made });
    firstFrame(ffmpeg, made, poster);
    for (const problem of new Set(problems)) console.log(`  Note, from the browser: ${problem}`);
    return { made, poster, seconds: Math.round((end - start) / 100) / 10 };
  } finally {
    await Promise.all(contexts.map((context) => context.close().catch(() => undefined)));
    await running.stop();
  }
}

/** Files on different disks cannot be renamed across, so go by way of a copy beside the target. */
function place(from, to) {
  copyFileSync(from, `${to}.new`);
  renameSync(`${to}.new`, to);
}

const failed = await withTalk(folder, async ({ talk, require, load }) => {
  const { demoModes } = talk;
  if (!demoModes || recordedModes(talk).length === 0) throw new Error('This talk does not offer a recorded mode. Give it one with demoModes in presentation/src/talk.tsx.');
  const usual = demoModes.modes[demoModes.defaultMode].demos === 'live' ? demoModes.defaultMode : Object.keys(demoModes.modes).find((name) => demoModes.modes[name].demos === 'live');
  const scenes = demoScenes(talk);
  const unknown = wanted.filter((id) => !scenes.has(id));
  if (unknown.length) throw new Error(`No demo scene is called ${unknown.join(', ')}. There are: ${[...scenes.keys()].join(', ')}`);

  const chromium = findPlaywright(folder);
  const ffmpeg = findEncoder(folder);
  const setupFile = recordingFile(folder, 'setup');
  const setup = setupFile ? (await load(setupFile)).default : null;
  const browser = await launchBrowser(chromium);
  mkdirSync(videoDir(folder), { recursive: true });
  let count = 0;
  try {
    for (const [id, { scene, cuts }] of scenes) {
      if (wanted.length && !wanted.includes(id)) continue;
      const { script, recording } = await recordingFor(folder, id, load);
      if (!recording) {
        console.log(`${id}: no script. Write presentation/recordings/${id}.ts`);
        count++;
        continue;
      }
      const work = option('--keep') ? join(resolve(option('--keep')), id) : mkdtempSync(join(tmpdir(), 'talk-demo-'));
      mkdirSync(work, { recursive: true });
      try {
        // Taken before recording: an edit made while it runs is a change since.
        const madeFrom = fingerprint(folder, scene, recording, { require, script });
        const { made, poster, seconds } = await record(id, { cuts, recording, mode: recording.mode ?? usual, setup, browser, ffmpeg, work });
        const data = readFileSync(made);
        place(made, join(videoDir(folder), `${id}.mp4`));
        place(poster, join(videoDir(folder), `${id}.jpg`));
        writeVideos(folder, { ...readVideos(folder), [id]: { sha256: sha(data), bytes: data.length, seconds, ...STAGE, madeFrom } });
        console.log(`${id}: ${seconds} s, ${megabytes(data.length)}`);
      } catch (error) {
        count++;
        console.error(`${id}: not recorded. ${error instanceof Error ? error.message : error}`);
      } finally {
        if (!option('--keep')) rmSync(work, { recursive: true, force: true });
      }
    }
  } finally {
    await browser.close();
  }
  return count;
}).catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  return 1;
});
process.exit(failed ? 1 : 0);
