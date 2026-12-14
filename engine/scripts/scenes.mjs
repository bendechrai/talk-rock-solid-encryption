#!/usr/bin/env node
/**
 * Print every scene a talk has, as "id  title". The talk's own Vite setup loads its talk.tsx,
 * so anything the slides import (stylesheets, pictures, globbed files) loads as it does on stage.
 *
 *   node engine/scripts/scenes.mjs [<talk folder>] [--json]
 */
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const folder = resolve(args.find((arg) => !arg.startsWith('--')) ?? process.cwd());
export async function scenesOf(talkFolder) {
  const root = join(talkFolder, 'presentation');
  // The talk's own Vite, so its plugins and version are the ones that build it.
  const require = createRequire(join(root, 'package.json'));
  const { createServer } = await import(require.resolve('vite'));
  const server = await createServer({ root, logLevel: 'silent', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { talk } = await server.ssrLoadModule('/src/talk.tsx');
    const { scenesById } = await server.ssrLoadModule('@talk/engine');
    return [...scenesById(talk).values()].map(({ id, title }) => ({ id, title }));
  } finally {
    await server.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const scenes = await scenesOf(folder);
  if (args.includes('--json')) console.log(JSON.stringify(scenes));
  else for (const scene of scenes) console.log(`${scene.id.padEnd(24)} ${scene.title}`);
  // Slides may start timers or channels as they load; none of that is wanted here.
  process.exit(0);
}
