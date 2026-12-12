/**
 * Shared by the engine's scripts: finding an engine in a checkout, copying it, and the manifest
 * that records which engine a talk carries.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

export const MANIFEST = '.engine.json';
// The engine repo's own git and ignore files stay behind when it is copied into a talk.
const SKIP = new Set(['node_modules', 'dist', '.git', '.gitignore', MANIFEST]);

/** Every file under `dir` the engine ships, as paths relative to it, in a stable order. */
export function files(dir) {
  const out = [];
  const walk = (at) => {
    for (const name of readdirSync(at).sort()) {
      if (SKIP.has(name)) continue;
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(dir, path));
    }
  };
  walk(dir);
  return out;
}

export function hash(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** The hash of every engine file, so a later update can tell whether anyone edited the copy. */
export function fingerprint(dir) {
  return Object.fromEntries(files(dir).map((file) => [file, hash(join(dir, file))]));
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function readManifest(engineDir) {
  const path = join(engineDir, MANIFEST);
  return existsSync(path) ? readJson(path) : null;
}

export function writeManifest(engineDir, manifest) {
  writeFileSync(join(engineDir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Files in the talk's copy that differ from what the manifest says was installed. */
export function drift(engineDir) {
  const manifest = readManifest(engineDir);
  if (!manifest?.files) return null;
  const now = fingerprint(engineDir);
  const changed = [];
  for (const [file, sum] of Object.entries(manifest.files)) {
    if (!(file in now)) changed.push(`deleted  ${file}`);
    else if (now[file] !== sum) changed.push(`edited   ${file}`);
  }
  for (const file of Object.keys(now)) if (!(file in manifest.files)) changed.push(`added    ${file}`);
  return changed;
}

/** The engine inside a checkout: its own repo has it at the root, a talk has it in `engine/`. */
export function engineIn(root) {
  for (const dir of [join(root, 'engine'), root]) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg) && readJson(pkg).name === '@talk/engine') return dir;
  }
  throw new Error(`No @talk/engine found in ${root}`);
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/**
 * A checkout of `source` at `ref`. A local folder is used as it is (its current files, whatever
 * the ref); anything else is cloned into a temporary folder. Call `done` when finished with it.
 */
export function checkout(source, ref) {
  const local = resolve(source);
  if (existsSync(local)) {
    let commit = null;
    try {
      commit = git(['rev-parse', 'HEAD'], local);
    } catch {
      // Not a git checkout: fine, there is just no commit to record.
    }
    return { root: local, commit, done: () => {} };
  }
  const dir = mkdtempSync(join(tmpdir(), 'talk-engine-'));
  const args = ['clone', '--quiet', '--depth', '1'];
  if (ref) args.push('--branch', ref);
  execFileSync('git', [...args, source, dir], { stdio: 'inherit' });
  return { root: dir, commit: git(['rev-parse', 'HEAD'], dir), done: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Replace `target` with the engine at `from`, and record where it came from. */
export function install(from, target, { source, ref, commit }) {
  rmSync(target, { recursive: true, force: true });
  cpSync(from, target, { recursive: true, filter: (path) => !SKIP.has(path.split(/[\\/]/).pop()) });
  const version = readJson(join(target, 'package.json')).version;
  writeManifest(target, { source, ref: ref ?? null, commit, version, files: fingerprint(target) });
  return version;
}
