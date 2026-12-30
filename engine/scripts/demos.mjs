/**
 * Shared by record-demos.mjs and check-demos.mjs: which demo scenes need a video, where everything
 * is kept, and whether a video still matches what it was made from.
 *
 * Videos live in `presentation/public/demos/`, one `<scene id>.mp4` each with its first frame beside
 * it as a `.jpg`. `videos.json` there records what each was made from, by fingerprint.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const DEFAULT_SOURCES = ['presentation/src/demo'];
const EXTENSIONS = ['.ts', '.mts', '.mjs', '.js'];

export const videoDir = (talk) => join(talk, 'presentation', 'public', 'demos');
const manifestPath = (talk) => join(videoDir(talk), 'videos.json');

export const sha = (data) => createHash('sha256').update(data).digest('hex');
const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** The talk's modes that show videos. */
export const recordedModes = (talk) => Object.entries(talk.demoModes?.modes ?? {}).filter(([, mode]) => mode.demos === 'recorded').map(([name]) => name);

/** Every demo scene that recorded mode shows, once each, with the cuts it is in. Audience-only ones are skipped on stage, so they need no video. */
export function demoScenes(talk) {
  const found = new Map();
  for (const [cut, scenes] of Object.entries(talk.cuts)) {
    for (const scene of scenes) {
      if (!scene.id.startsWith('demo-') || scene.audienceOnly) continue;
      const entry = found.get(scene.id) ?? { scene, cuts: [] };
      entry.cuts.push(cut);
      found.set(scene.id, entry);
    }
  }
  return found;
}

/** A script of the talk's in `presentation/recordings/`, whichever way it is written, or null. */
export function recordingFile(talk, name) {
  return EXTENSIONS.map((extension) => join(talk, 'presentation', 'recordings', `${name}${extension}`)).find(isFile) ?? null;
}

/** A script and every file it imports by a relative path, and so on. */
export function withImports(file, found = new Set()) {
  if (found.has(file)) return found;
  found.add(file);
  for (const [, , path] of readFileSync(file, 'utf8').matchAll(/(\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const target = resolve(dirname(file), path);
    const match = [target, ...[...EXTENSIONS, '.tsx', '.json'].map((extension) => target + extension)].find(isFile);
    if (match) withImports(match, found);
  }
  return found;
}

/** The files at a path: itself, or everything in it. */
function filesAt(path) {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).filter((name) => name !== '.DS_Store' && name !== 'node_modules').flatMap((name) => filesAt(join(path, name)));
}

/**
 * The scene as it first appears, as markup. It catches a change to what the scene passes its demo,
 * which the demo's own files would not show. A scene that cannot be drawn without a browser, or that
 * is not the same twice, gives null and is judged by its files alone.
 */
function markup(scene, require) {
  try {
    const { createElement } = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    const draw = () => renderToStaticMarkup(createElement(scene.View));
    const first = draw();
    return first === draw() ? first : null;
  } catch {
    return null;
  }
}

/** What a scene's video depends on: the scene, its script, the files that draw it and the data it plays back. */
export function fingerprint(talkFolder, scene, recording, { require, script }) {
  const sources = recording?.sources ?? DEFAULT_SOURCES;
  const paths = new Set([
    ...(script ? withImports(script) : []),
    ...[...sources, ...(recording?.data ?? [])].flatMap((path) => filesAt(join(talkFolder, path))),
  ]);
  const name = (path) => relative(talkFolder, path).split(sep).join('/');
  return {
    scene: sha(JSON.stringify([scene.id, scene.title, scene.steps.length, markup(scene, require)])),
    files: Object.fromEntries([...paths].map((path) => [name(path), sha(readFileSync(path))]).sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

/** What has changed since, in words. Nothing means the video is up to date. */
export function changes(was, now) {
  const out = [];
  if (was.scene !== now.scene) out.push('the scene itself changed');
  for (const file of Object.keys(was.files)) {
    if (!(file in now.files)) out.push(`${file} is gone, or no longer listed`);
    else if (was.files[file] !== now.files[file]) out.push(`${file} changed`);
  }
  for (const file of Object.keys(now.files)) if (!(file in was.files)) out.push(`${file} is new`);
  return out;
}

export function readVideos(talk) {
  const path = manifestPath(talk);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
}

export function writeVideos(talk, videos) {
  const sorted = Object.fromEntries(Object.entries(videos).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(manifestPath(talk), `${JSON.stringify(sorted, null, 2)}\n`);
}

/** A scene's script as the talk wrote it, with its path, or nulls when there is none. */
export async function recordingFor(talkFolder, id, load) {
  const script = recordingFile(talkFolder, id);
  return { script, recording: script ? (await load(script)).default : null };
}

export const megabytes = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;
