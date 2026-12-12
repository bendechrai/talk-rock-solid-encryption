#!/usr/bin/env node
/**
 * Bring this talk's copy of the engine up to date.
 *
 *   npm run engine:update -- [source] [--ref <branch or tag>] [--force]
 *   npm run engine:check
 *
 * `source` is a git URL or a folder holding the engine (its own repo, or another talk). Without
 * it, the source recorded last time is used. The talk's `engine/` folder is replaced, and
 * `engine/.engine.json` records where it came from, so the change is one reviewable diff.
 *
 * A copy someone has edited in place is not overwritten unless `--force` is given: those edits
 * belong in the engine itself, or they will be lost at the next update.
 */
import { resolve } from 'node:path';
import { checkout, drift, engineIn, install, readJson, readManifest } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const positional = args.filter((arg, i) => !arg.startsWith('--') && !['--ref'].includes(args[i - 1]));

const talk = resolve(process.cwd());
const target = resolve(talk, 'engine');
const manifest = readManifest(target);
const current = readJson(resolve(target, 'package.json')).version;
const changed = drift(target);

if (flag('--check')) {
  console.log(`Engine ${current}${manifest ? ` from ${manifest.source}${manifest.ref ? ` (${manifest.ref})` : ''}` : ' (no record of where it came from)'}`);
  if (changed === null) console.log('No fingerprint recorded, so local edits cannot be checked.');
  else if (changed.length === 0) console.log('The copy matches what was installed.');
  else {
    console.log('Edited since it was installed:');
    for (const line of changed) console.log(`  ${line}`);
    process.exitCode = 1;
  }
  process.exit();
}

const source = positional[0] ?? manifest?.source;
if (!source) {
  console.error('Say where the engine comes from: npm run engine:update -- <git URL or folder>');
  process.exit(2);
}
if (changed?.length && !flag('--force')) {
  console.error('This talk\'s engine has been edited in place. Move these changes into the engine first, or run again with --force to drop them:');
  for (const line of changed) console.error(`  ${line}`);
  process.exit(1);
}

const ref = option('--ref') ?? (positional[0] ? undefined : manifest?.ref ?? undefined);
const repo = checkout(source, ref);
try {
  const from = engineIn(repo.root);
  if (resolve(from) === target) {
    console.error('That is this talk\'s own engine.');
    process.exit(2);
  }
  // A folder is recorded as given, so a teammate's checkout can point at their own copy.
  const version = install(from, target, { source, ref, commit: repo.commit });
  console.log(`Engine ${current} -> ${version}${repo.commit ? ` (${repo.commit.slice(0, 7)})` : ''}`);
  console.log('Next: npm install && npm run typecheck && npm test, then look over the diff in engine/.');
} finally {
  repo.done();
}
