/**
 * The recorder's own parts: finding a browser and an encoder without the engine depending on either,
 * catching a page's frames, and turning them into a video.
 */
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const STAGE = { width: 1920, height: 1080 };
export const FPS = 30;

/** Playwright as the talk has it. Only a talk that records needs it. */
export function findPlaywright(talk) {
  for (const from of [talk, join(talk, 'presentation')]) {
    const require = createRequire(join(from, 'package.json'));
    for (const name of ['playwright', '@playwright/test', 'playwright-core']) {
      try {
        return require(name).chromium;
      } catch {
        // Not that one.
      }
    }
  }
  throw new Error('Recording needs Playwright, and this talk does not have it. Install it in the talk: npm install --save-dev @playwright/test');
}

/** Chromium builds already on this computer, newest first, for when Playwright's own is not. */
function cachedBrowsers() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH
    ?? (process.platform === 'darwin' ? join(homedir(), 'Library/Caches/ms-playwright') : process.platform === 'win32' ? join(homedir(), 'AppData/Local/ms-playwright') : join(homedir(), '.cache/ms-playwright'));
  if (!existsSync(cache)) return [];
  const builds = readdirSync(cache).filter((name) => /^chromium(_headless_shell)?-\d+$/.test(name)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  return builds.flatMap((build) => readdirSync(join(cache, build)).flatMap((dir) => [
    'chrome-headless-shell', 'chrome-headless-shell.exe', 'headless_shell', 'chrome', 'chrome.exe', 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'Chromium.app/Contents/MacOS/Chromium',
  ].map((name) => join(cache, build, dir, name)))).filter((path) => existsSync(path));
}

/** Playwright's own Chromium; or TALK_BROWSER, the path of one; or else a build another project left in Playwright's cache. Never downloads one. */
export async function launchBrowser(chromium) {
  if (process.env.TALK_BROWSER) return chromium.launch({ executablePath: process.env.TALK_BROWSER });
  if (existsSync(chromium.executablePath())) return chromium.launch();
  const [executablePath] = cachedBrowsers();
  if (executablePath) return chromium.launch({ executablePath });
  throw new Error('No browser to record with. Install one with "npx playwright install chromium", or set TALK_BROWSER to the path of a Chromium or Chrome.');
}

/** FFMPEG_PATH, or ffmpeg on the PATH, or the ffmpeg-static package if the talk has it. It has to have the H.264 encoder. */
export function findEncoder(talk) {
  const candidates = [process.env.FFMPEG_PATH, 'ffmpeg'];
  try {
    candidates.push(createRequire(join(talk, 'package.json'))('ffmpeg-static'));
  } catch {
    // The talk does not have it, which is fine.
  }
  for (const path of candidates.filter(Boolean)) {
    try {
      if (/\blibx264\b/.test(execFileSync(path, ['-hide_banner', '-encoders'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))) return path;
    } catch {
      // Not there, or not one that runs.
    }
  }
  throw new Error('Recording needs ffmpeg with libx264. Install it ("brew install ffmpeg"), set FFMPEG_PATH to one, or add it to the talk with "npm install --save-dev ffmpeg-static".');
}

/**
 * Catch what a page shows from now on. Chromium sends a frame each time something changes, with the
 * moment it was shown; they are kept on disk, no more than one for each frame of the video.
 */
export async function capture(page, size, dir) {
  mkdirSync(dir, { recursive: true });
  const frames = [];
  const keep = (data, at) => {
    const last = frames.at(-1);
    if (last && Math.floor(last.at * FPS / 1000) === Math.floor(at * FPS / 1000)) {
      writeFileSync(last.file, data);
      last.at = at;
      return;
    }
    const file = join(dir, `${String(frames.length).padStart(6, '0')}.jpg`);
    writeFileSync(file, data);
    frames.push({ file, at });
  };
  // A page that is holding still may send nothing, so begin with a picture of it.
  keep(await page.screenshot({ type: 'jpeg', quality: 100 }), Date.now());
  await page.screencast.start({ size, quality: 100, onFrame: ({ data, timestamp }) => keep(data, timestamp) });
  return { frames, stop: () => page.screencast.stop() };
}

/** Which caught frame each frame of the video shows: the last one shown by then. */
export function schedule(frames, start, end) {
  const count = Math.max(1, Math.round(((end - start) / 1000) * FPS));
  let index = 0;
  return Array.from({ length: count }, (_, n) => {
    const now = start + (n * 1000) / FPS;
    while (index + 1 < frames.length && frames[index + 1].at <= now) index++;
    return index;
  });
}

async function feed(stream, frames, order) {
  let shown = -1;
  let data;
  for (const index of order) {
    if (index !== shown) {
      data = readFileSync(frames[index].file);
      shown = index;
    }
    if (!stream.write(data)) await once(stream, 'drain');
  }
  stream.end();
}

/** When the second view is in the picture, as a condition for ffmpeg, from the moments it was shown and hidden. */
export function shownWhen(switches, start) {
  const at = (ms) => Math.max(0, (ms - start) / 1000).toFixed(3);
  const spans = [];
  let since = '0.000';
  for (const { shown, at: ms } of switches) {
    if (shown && since === null) since = at(ms);
    else if (!shown && since !== null) {
      spans.push(`between(t,${since},${at(ms)})`);
      since = null;
    }
  }
  if (since !== null) spans.push(`gte(t,${since})`);
  return spans.join('+') || '0';
}

/** Where the stage and the second view sit in the picture. The frame around the view is drawn in CSS and laid on top. */
export function arrange(view) {
  if (!view) return null;
  const { width = 390, height = 844, shownHeight = 900, layout = 'over', side = 'right' } = view;
  const [margin, bezel, even] = [48, 16, (n) => 2 * Math.round(n / 2)];
  const h = even(Math.min(shownHeight, STAGE.height - 2 * (bezel + 8)));
  const w = even((h * width) / height);
  const column = w + 2 * (bezel + margin);
  const x = side === 'right' ? STAGE.width - margin - bezel - w : margin + bezel;
  const box = { x, y: even((STAGE.height - h) / 2), w, h };
  if (layout === 'over') return { width, height, bezel, box, stage: null };
  const stageWidth = even(STAGE.width - column);
  const stageHeight = even((stageWidth * STAGE.height) / STAGE.width);
  return { width, height, bezel, box, stage: { x: side === 'right' ? 0 : STAGE.width - stageWidth, y: even((STAGE.height - stageHeight) / 2), w: stageWidth, h: stageHeight } };
}

/** The phone's edge, as a picture with a hole in it. */
export async function drawBezel(browser, { box, bezel }, path) {
  const page = await browser.newPage({ viewport: { width: box.w + 2 * bezel, height: box.h + 2 * bezel } });
  await page.setContent(`<body style="margin:0;background:transparent;overflow:hidden"><div style="position:fixed;inset:0;border-radius:44px;overflow:hidden"><div style="position:absolute;inset:${bezel}px;border-radius:30px;box-shadow:0 0 0 60px #05080f"></div><div style="position:absolute;inset:0;border:3px solid #6b7a99;border-radius:44px"></div></div></body>`);
  await page.screenshot({ path, omitBackground: true });
  await page.close();
}

/**
 * Make the video: H.264 in MP4, which every current browser plays, at 1920x1080 and 30 frames a
 * second. Quality is fixed (`crf`) and the size follows from it; slides are mostly still, so it is small.
 */
export async function encode(ffmpeg, { stage, view, layout, bezelPath, switches = [], start, end, backdrop, crf, output }) {
  const jpegs = (pipe) => ['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', pipe];
  const args = ['-hide_banner', '-loglevel', 'error', '-y', ...jpegs('pipe:0')];
  // JPEG frames use the full range and older colours; say so, or the video's background would not match the slide's.
  const colours = 'scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1';
  let graph = `[0:v]${colours}[out]`;
  if (layout) {
    const { box, bezel, stage: smaller } = layout;
    args.push(...jpegs('pipe:3'), '-i', bezelPath);
    const base = smaller
      ? `[0:v]scale=${smaller.w}:${smaller.h}:flags=lanczos:in_range=full:out_range=full,pad=${STAGE.width}:${STAGE.height}:${smaller.x}:${smaller.y}:color=${backdrop}[base]`
      : '[0:v]null[base]';
    const enable = `enable='${shownWhen(switches, start)}'`;
    graph = `${base};[1:v]scale=${box.w}:${box.h}:flags=lanczos:in_range=full:out_range=full[view];[base][view]overlay=${box.x}:${box.y}:format=yuv444:${enable}[both];[both][2:v]overlay=${box.x - bezel}:${box.y - bezel}:format=yuv444:${enable},${colours}[out]`;
  }
  args.push(
    '-filter_complex', graph, '-map', '[out]', '-an',
    '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-level:v', '4.1', '-crf', String(crf), '-g', String(FPS * 2),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    // The index goes at the front, so it can start before it has all arrived.
    '-movflags', '+faststart', output,
  );
  const child = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe', ...(layout ? ['pipe'] : [])] });
  let problem = '';
  child.stderr.on('data', (chunk) => { problem += chunk; });
  // If it stops early the pipes break too; its own message says why.
  const pipes = [child.stdin, ...(layout ? [child.stdio[3]] : [])];
  for (const pipe of pipes) pipe.on('error', () => undefined);
  const ended = new Promise((done, fail) => {
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg failed (${code}): ${problem.trim()}`))));
  });
  const fed = [feed(child.stdin, stage, schedule(stage, start, end)), ...(layout ? [feed(child.stdio[3], view, schedule(view, start, end))] : [])];
  await Promise.race([ended, Promise.all(fed).then(() => ended)]);
}

/** The video's first frame, shown until it starts and as the notes window's "next slide". */
export function firstFrame(ffmpeg, video, output) {
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-frames:v', '1', '-q:v', '3', '-update', '1', output], { stdio: ['ignore', 'ignore', 'inherit'] });
}
