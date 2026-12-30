#!/usr/bin/env node
/**
 * Check that a talk which offers recorded mode has a video for every demo scene in every cut, and
 * that each still matches the scene, its recording script and any captured data.
 *
 *   node engine/scripts/check-demos.mjs [<talk folder>]          fails if one is missing or out of date
 *   node engine/scripts/check-demos.mjs --allow-stale            only says which are out of date
 *   node engine/scripts/check-demos.mjs --accept <scene id>,...  you have looked, and the video is still right
 *
 * It needs no browser and no encoder, so it is quick enough for a pre-push hook. `--accept` is also
 * how to put in a video made some other way: save it as presentation/public/demos/<scene id>.mp4.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { changes, demoScenes, fingerprint, megabytes, readVideos, recordedModes, recordingFor, sha, videoDir, writeVideos } from './demos.mjs';
import { withTalk } from './scenes.mjs';

const args = process.argv.slice(2);
const acceptAt = args.indexOf('--accept');
const accept = acceptAt === -1 ? [] : (args[acceptAt + 1] ?? '').split(',').filter(Boolean);
if (acceptAt !== -1 && accept.length === 0) {
  console.error('Say which: --accept <scene id>,<scene id>');
  process.exit(2);
}
const folder = resolve(args.find((arg, i) => !arg.startsWith('--') && (acceptAt === -1 || i !== acceptAt + 1)) ?? process.cwd());

/** Whether git has the file, or null when this is not a git checkout. */
function inGit(path) {
  try {
    return execFileSync('git', ['ls-files', '--', path], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
  } catch {
    return null;
  }
}

const failures = await withTalk(folder, async ({ talk, require, load }) => {
  if (recordedModes(talk).length === 0) {
    console.log('This talk does not offer a recorded mode, so it needs no videos.');
    return 0;
  }
  const scenes = demoScenes(talk);
  const unknown = accept.filter((id) => !scenes.has(id));
  if (unknown.length) {
    console.error(`No demo scene is called ${unknown.join(', ')}. There are: ${[...scenes.keys()].join(', ')}`);
    return 1;
  }
  const videos = readVideos(folder);
  let failed = 0;
  let total = 0;
  for (const [id, { scene, cuts }] of scenes) {
    const say = (state, why = []) => console.log(`${state.padEnd(12)} ${id} (${cuts.join(', ')})${why.length ? `\n${why.map((line) => `             - ${line}`).join('\n')}` : ''}`);
    const { script, recording } = await recordingFor(folder, id, load);
    const file = join(videoDir(folder), `${id}.mp4`);
    if (!existsSync(file)) {
      failed++;
      say('MISSING', [script ? `record it: npm run demos:record -- ${id}` : `write presentation/recordings/${id}.ts, then: npm run demos:record -- ${id}`]);
      continue;
    }
    const data = readFileSync(file);
    total += data.length;
    const now = fingerprint(folder, scene, recording, { require, script });
    if (accept.includes(id)) videos[id] = { ...(videos[id]?.sha256 === sha(data) ? videos[id] : {}), sha256: sha(data), bytes: data.length, madeFrom: now };
    const known = videos[id];
    const why = !known ? ['videos.json has no record of it; look at it, then --accept it']
      : known.sha256 !== sha(data) ? ['the file is not the one videos.json describes; look at it, then --accept it']
        : changes(known.madeFrom, now);
    if (why.length) {
      if (!args.includes('--allow-stale')) failed++;
      say('OUT OF DATE', why);
    } else say('ok', inGit(file) === false ? ['git does not have it yet, so a deployed talk would not either'] : []);
  }
  if (accept.length) writeVideos(folder, videos);
  if (existsSync(videoDir(folder))) {
    for (const name of readdirSync(videoDir(folder))) {
      if (name.endsWith('.mp4') && !scenes.has(name.slice(0, -4))) console.log(`${'not used'.padEnd(12)} ${relative(folder, join(videoDir(folder), name))}`);
    }
  }
  console.log(`${scenes.size} demo scene(s), ${megabytes(total)} of video, ${failed} to fix.`);
  return failed;
});
// Slides may start timers or channels as they load; none of that is wanted here.
process.exit(failures ? 1 : 0);
