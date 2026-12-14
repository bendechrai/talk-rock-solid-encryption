#!/usr/bin/env node
/**
 * Start a new talk from old ones.
 *
 *   npm run talk:new -- <new folder> --title "The new talk" [--base <talk folder>]
 *                       [--scenes id,id,...] [--from <talk folder>=id,id,...]... [--cut 30]
 *   npm run talk:new -- --list [<talk folder>]
 *
 * The new talk is a copy of the base talk (this one, unless --base says otherwise): its engine,
 * look, art, demos and server all come along, so it runs as soon as it is installed. The new
 * talk's own repo, history and deployment are up to you; nothing here touches the old talks.
 *
 * With --scenes, the new talk gives just those scenes of the base talk, in that order. With
 * --from, scenes come from another talk too: that talk's slides (presentation/src) are copied in
 * under presentation/src/from/<name>/, and the ids after "=" are picked from it. Mix them in any
 * order with a prefix: --scenes title,ten-steps:act-1,takeaways (base ids bare, others by name).
 *
 * --list prints the scene ids a talk has, to pick from.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { readJson } from './lib.mjs';
import { scenesOf } from './scenes.mjs';

const args = process.argv.slice(2);
const values = (name) => args.flatMap((arg, i) => (arg === name && args[i + 1] !== undefined ? [args[i + 1]] : []));
const value = (name) => values(name).at(-1);
const taken = new Set(['--title', '--base', '--scenes', '--from', '--cut', '--speaker']);
const positional = args.filter((arg, i) => !arg.startsWith('--') && !taken.has(args[i - 1]));

/** Folders and files that belong to one copy of a talk, not to the talk itself. */
const LOCAL = new Set(['.git', 'node_modules', 'dist', 'data', '.env', '.env.local', '.railway', '.DS_Store', 'test-results', 'shots']);

function talkName(folder) {
  return basename(resolve(folder)).replace(/^talk-/, '');
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (LOCAL.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/**
 * The scene ids a talk has, from its own talk.tsx (see scenes.mjs). A talk that cannot be loaded
 * that way, say one with nothing installed, is read instead: every `id: '...'` and the first
 * argument of every helper that makes a scene. Good enough to pick from; the talk itself checks
 * the picks when it loads.
 */
async function sceneIds(talk) {
  try {
    return (await scenesOf(talk)).map((scene) => scene.id);
  } catch {
    const ids = new Set();
    for (const file of walk(join(talk, 'presentation', 'src'))) {
      if (!/\.tsx?$/.test(file) || file.includes(join('src', 'from'))) continue;
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/\bid:\s*'([a-z][a-z0-9-]*)'/g)) ids.add(match[1]);
      for (const match of text.matchAll(/\b[a-zA-Z]*(?:Scene|Title)\(\s*'([a-z][a-z0-9-]*)'/g)) ids.add(match[1]);
    }
    return [...ids];
  }
}

/** The folder in a talk's repo that holds the workspace package called `name`. */
function workspaceOf(talk, name) {
  const roots = readJson(join(talk, 'package.json')).workspaces ?? [];
  for (const dir of roots) {
    const pkg = join(talk, dir, 'package.json');
    if (existsSync(pkg) && readJson(pkg).name === name) return join(talk, dir);
  }
  return null;
}

function isTalk(folder) {
  return existsSync(join(folder, 'presentation', 'src', 'talk.tsx')) && existsSync(join(folder, 'engine', 'package.json'));
}

const here = resolve(process.cwd());

if (args.includes('--list')) {
  const talk = resolve(positional[0] ?? here);
  console.log((await sceneIds(talk)).join('\n'));
  process.exit(0);
}

const target = positional[0] && resolve(positional[0]);
const title = value('--title');
if (!target || !title) {
  console.error('Usage: npm run talk:new -- <new folder> --title "The new talk" [--base <talk>] [--scenes ids] [--from <talk>=ids] [--cut 30]');
  process.exit(2);
}
if (existsSync(target) && readdirSync(target).length) {
  console.error(`${target} already has files in it. Choose a new folder.`);
  process.exit(2);
}
const base = resolve(value('--base') ?? here);
if (!isTalk(base)) {
  console.error(`${base} is not a talk on the shared engine (it needs engine/ and presentation/src/talk.tsx).`);
  process.exit(2);
}

// Other talks to take scenes from, by name.
const sources = new Map();
for (const spec of values('--from')) {
  const [folder, ids = ''] = spec.split('=');
  const path = resolve(folder);
  if (!existsSync(join(path, 'presentation', 'src'))) {
    console.error(`${folder} has no presentation/src to take scenes from.`);
    process.exit(2);
  }
  const name = slug(talkName(path));
  sources.set(name, { path, ids: ids.split(',').filter(Boolean), onEngine: isTalk(path) });
}

const warnings = [];

// 1. The base talk, whole: engine, look, art, demos and server.
mkdirSync(target, { recursive: true });
cpSync(base, target, { recursive: true, filter: (path) => !LOCAL.has(basename(path)) || path === base });
const baseName = slug(talkName(base));
const oldTitle = (() => {
  const match = readFileSync(join(base, 'presentation', 'src', 'talk.tsx'), 'utf8').match(/title:\s*'((?:[^'\\]|\\.)*)'/);
  return match ? match[1] : null;
})();

// The base talk's docs, plans and session notes are about the old talk.
for (const old of ['docs', 'README.md']) rmSync(join(target, old), { recursive: true, force: true });

// 2. Scenes from other talks, each in its own folder so their imports still resolve.
const presentation = join(target, 'presentation');
const workspaces = [];
const demoNotes = new Set();
const newDeps = readJson(join(presentation, 'package.json'));
for (const [name, source] of sources) {
  const into = join(presentation, 'src', 'from', name);
  cpSync(join(source.path, 'presentation', 'src'), into, { recursive: true });
  // Their own entry point would mount a second talk: only their scenes are wanted.
  rmSync(join(into, 'main.tsx'), { force: true });
  if (!source.onEngine) warnings.push(`${name} is not on the shared engine yet, so its scenes import an older engine. Move it onto the engine first.`);
  // Pictures and fonts the slides load by address.
  const publicDir = join(source.path, 'presentation', 'public');
  if (existsSync(publicDir)) {
    for (const file of walk(publicDir)) {
      const to = join(presentation, 'public', relative(publicDir, file));
      if (existsSync(to)) {
        if (readFileSync(to).compare(readFileSync(file)) !== 0) warnings.push(`public/${relative(publicDir, file)} differs between ${baseName} and ${name}; kept ${baseName}'s.`);
        continue;
      }
      mkdirSync(join(to, '..'), { recursive: true });
      cpSync(file, to);
    }
  }
  // Packages the copied slides use.
  const theirs = readJson(join(source.path, 'presentation', 'package.json')).dependencies ?? {};
  for (const [dep, version] of Object.entries(theirs)) {
    if (newDeps.dependencies[dep]) continue;
    newDeps.dependencies[dep] = version;
    if (version !== '*') continue;
    // One of that talk's own packages, usually what its demo shares with its server. Bring it
    // along as a workspace so the slides build; the live demo itself still needs that server.
    const workspace = workspaceOf(source.path, dep);
    if (!workspace) {
      warnings.push(`Slides from ${name} use ${dep}, which could not be found in that talk.`);
      continue;
    }
    const into = join('from', name, basename(workspace));
    cpSync(workspace, join(target, into), { recursive: true, filter: (path) => !LOCAL.has(basename(path)) });
    // Its tsconfig extends the talk's shared one, one folder up.
    const baseConfig = join(source.path, 'tsconfig.base.json');
    if (existsSync(baseConfig)) cpSync(baseConfig, join(target, 'from', name, 'tsconfig.base.json'));
    workspaces.push(into);
    demoNotes.add(name);
  }
}
writeFileSync(join(presentation, 'package.json'), `${JSON.stringify(newDeps, null, 2)}\n`);
for (const name of demoNotes) warnings.push(`Live demos from ${name} need that talk's demo server, which this talk does not have: its demo slides will show, but not work, until the demo is brought across.`);

// 3. The new talk's config. The base talk's config stays as the library its scenes come from.
const src = join(presentation, 'src');
renameSync(join(src, 'talk.tsx'), join(src, 'library.tsx'));
const speaker = value('--speaker') ?? (readFileSync(join(src, 'library.tsx'), 'utf8').match(/speaker:\s*'([^']*)'/)?.[1] ?? 'the speaker');
const cut = value('--cut') ?? null;

const picks = [];
const scenesArg = value('--scenes');
if (scenesArg) {
  for (const item of scenesArg.split(',').filter(Boolean)) {
    const [from, id] = item.includes(':') ? item.split(':') : [null, item];
    if (from && !sources.has(from)) {
      console.error(`--scenes names ${from}, but no --from talk is called that. Talks given: ${[...sources.keys()].join(', ') || 'none'}`);
      process.exit(2);
    }
    picks.push({ from, id });
  }
}
// --from ids not placed by --scenes go after the base talk's picks, in the order given.
for (const [name, source] of sources) {
  for (const id of source.ids) if (!picks.some((pick) => pick.from === name && pick.id === id)) picks.push({ from: name, id });
}
// Check the picks against what each talk declares, so a typo shows now and not on stage.
const known = new Map([[null, await sceneIds(base)]]);
for (const [name, source] of sources) known.set(name, await sceneIds(source.path));
for (const pick of picks) {
  if (!known.get(pick.from).includes(pick.id)) warnings.push(`${pick.from ?? baseName} has no scene called ${pick.id} that this script could see. The talk will say so when it loads if it is really missing.`);
}

const seen = new Map();
for (const pick of picks) {
  const where = pick.from ?? baseName;
  if (seen.has(pick.id)) warnings.push(`Two scenes are called ${pick.id} (from ${seen.get(pick.id)} and ${where}). Each scene needs its own id, since the address names it: give one a new id in talk.tsx with { ...scene, id: 'new-id' }.`);
  else seen.set(pick.id, where);
}

const ident = (name) => name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()).replace(/^[0-9]/, '_$&');
const imports = [`import { pickScenes, type TalkConfig } from '@talk/engine';`, `import { talk as library } from './library.tsx';`];
for (const name of sources.keys()) {
  if (sources.get(name).onEngine) imports.push(`import { talk as ${ident(name)} } from './from/${name}/talk.tsx';`);
}
const json = (text) => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
let body;
if (picks.length) {
  // Consecutive picks from one talk become one pickScenes call.
  const runs = [];
  for (const pick of picks) {
    const last = runs.at(-1);
    if (last && last.from === pick.from) last.ids.push(pick.id);
    else runs.push({ from: pick.from, ids: [pick.id] });
  }
  const lines = runs.map((run) => `  ...pickScenes(${run.from ? ident(run.from) : 'library'}, [${run.ids.map(json).join(', ')}]),`);
  const cutName = cut ?? 'talk';
  body = `/** The scenes of this talk, in order, picked from the talks it grew out of. */
const scenes = [
${lines.join('\n')}
];

export const talk: TalkConfig = {
  title: ${json(title)},
  speaker: ${json(speaker)},
  cuts: { ${json(cutName)}: scenes },
  defaultCut: ${json(cutName)},${cut ? '' : `\n  cutLabel: () => 'Full talk',`}
};
`;
} else {
  body = `/** For now this talk gives the same cuts as the one it was copied from. Pick its own scenes as it takes shape. */
export const talk: TalkConfig = {
  ...library,
  title: ${json(title)},
  speaker: ${json(speaker)},
};
`;
}
writeFileSync(join(src, 'talk.tsx'), `${imports.join('\n')}\n\n${body}`);

// 4. Names: the package, the browser tab.
const rootPkg = readJson(join(target, 'package.json'));
rootPkg.name = slug(title) || slug(basename(target));
rootPkg.workspaces = [...(rootPkg.workspaces ?? []), ...workspaces];
// The image installs every workspace before building, so it needs the borrowed ones too.
const dockerfile = join(target, 'Dockerfile');
if (workspaces.length && existsSync(dockerfile)) {
  const text = readFileSync(dockerfile, 'utf8');
  if (text.includes('RUN npm ci') && !text.includes('COPY from from')) writeFileSync(dockerfile, text.replace('RUN npm ci', 'COPY from from\nRUN npm ci'));
  else warnings.push('Add the from/ folder to the Dockerfile so the image installs it.');
}
writeFileSync(join(target, 'package.json'), `${JSON.stringify(rootPkg, null, 2)}\n`);
const index = join(presentation, 'index.html');
if (existsSync(index)) writeFileSync(index, readFileSync(index, 'utf8').replace(/<title>[^<]*<\/title>/, `<title>${title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</title>`));
writeFileSync(join(target, 'README.md'), `# ${title}

Started from ${baseName}${sources.size ? ` with scenes from ${[...sources.keys()].join(', ')}` : ''}, on the shared talk engine.

\`\`\`sh
npm install
npm run dev        # the slides and the demo server, with reloading
npm run typecheck
npm test
\`\`\`

The slides are picked in \`presentation/src/talk.tsx\`. \`npm run engine:update\` brings in a newer engine.
`);

// 5. What still shows the old talk.
if (oldTitle) {
  const words = oldTitle.split(/\s+/).filter((word) => word.length > 3).slice(0, 2);
  for (const file of walk(src)) {
    if (!/\.tsx?$/.test(file) || file.endsWith('library.tsx') || file.includes(join('src', 'from'))) continue;
    const text = readFileSync(file, 'utf8');
    if (words.length && words.every((word) => text.includes(word))) warnings.push(`${relative(target, file)} mentions the old title. The title slide, at least, is yours to rewrite.`);
  }
}
if (existsSync(join(target, 'CLAUDE.md'))) warnings.push('CLAUDE.md came from the old talk; read it over before you rely on it.');

console.log(`Made ${relative(here, target) || target}: "${title}"${picks.length ? `, ${picks.length} scenes` : ''}.`);
for (const warning of [...new Set(warnings)]) console.log(`  Note: ${warning}`);
console.log(`Next: cd ${relative(here, target) || target} && npm install && npm run typecheck && npm run dev`);
process.exit(0);
