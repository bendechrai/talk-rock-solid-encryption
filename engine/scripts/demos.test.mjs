import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { arrange, schedule, shownWhen, STAGE } from './capture.mjs';
import { changes, demoScenes, fingerprint, recordingFile, withImports } from './demos.mjs';

const require = createRequire(import.meta.url);

/** A folder with these files in it. */
function folder(files) {
  const dir = mkdtempSync(join(tmpdir(), 'talk-demos-'));
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  for (const [path, text] of Object.entries(files)) write(path, text);
  return { dir, write };
}

const scene = (id, more = {}) => ({ id, title: id, steps: [], View: () => id, ...more });

test('every cut\'s demo scenes need a video, except those recorded mode skips', () => {
  const [one, two, crowd] = [scene('demo-1'), scene('demo-2'), scene('demo-hello', { audienceOnly: true })];
  const found = demoScenes({ cuts: { 30: [scene('title'), crowd, one], 60: [one, two] } });
  assert.deepEqual([...found].map(([id, { cuts }]) => [id, cuts]), [['demo-1', ['30', '60']], ['demo-2', ['60']]]);
});

test('a script brings the files it imports, and theirs', () => {
  const { dir } = folder({
    'presentation/recordings/demo-1.ts': "import type { Page } from '@playwright/test';\nimport { tap } from './lib/tap.ts';\nexport default {};",
    'presentation/recordings/lib/tap.ts': "import '../data.json';\nexport { more } from './more';",
    'presentation/recordings/lib/more.ts': "import './tap.ts';",
    'presentation/recordings/data.json': '{}',
    'presentation/recordings/unrelated.ts': '',
  });
  const script = recordingFile(dir, 'demo-1');
  assert.deepEqual([...withImports(script)].map((path) => path.slice(dir.length + 1)).sort(), [
    'presentation/recordings/data.json', 'presentation/recordings/demo-1.ts', 'presentation/recordings/lib/more.ts', 'presentation/recordings/lib/tap.ts',
  ]);
  assert.equal(recordingFile(dir, 'demo-2'), null);
});

test('a video is out of date when its scene, script, sources or data change, and not otherwise', () => {
  const { dir, write } = folder({
    'presentation/recordings/demo-1.ts': 'export default {}',
    'presentation/src/demo/Demo.tsx': 'one',
    'presentation/src/scenes/other.tsx': 'a slide',
    'captured/run.json': '{}',
  });
  const recording = { data: ['captured/run.json'] };
  const script = recordingFile(dir, 'demo-1');
  const take = (from = scene('demo-1'), as = recording) => fingerprint(dir, from, as, { require, script });
  const was = take();
  assert.deepEqual(changes(was, take()), []);
  write('presentation/src/scenes/other.tsx', 'a slide, reworded');
  assert.deepEqual(changes(was, take()), [], 'another slide is nothing to do with it');

  write('captured/run.json', '{"answer": 2}');
  assert.deepEqual(changes(was, take()), ['captured/run.json changed']);
  write('captured/run.json', '{}');
  write('presentation/src/demo/New.tsx', '');
  assert.deepEqual(changes(was, take()), ['presentation/src/demo/New.tsx is new']);
  rmSync(join(dir, 'presentation/src/demo'), { recursive: true });
  assert.deepEqual(changes(was, take()), ['presentation/src/demo/Demo.tsx is gone, or no longer listed']);
  write('presentation/src/demo/Demo.tsx', 'one');
  assert.deepEqual(changes(was, take(scene('demo-1', { title: 'Renamed' }))), ['the scene itself changed']);
  assert.deepEqual(changes(was, take(scene('demo-1', { notes: 'New notes' }))), [], 'notes are not in the picture');
  assert.deepEqual(changes(was, take(scene('demo-1', { View: () => 'different' }))), ['the scene itself changed']);
});

test('a scene that is never the same twice, or needs a browser, is judged by its files', () => {
  const { dir } = folder({});
  const take = (View) => fingerprint(dir, scene('demo-1', { View }), null, { require, script: null });
  assert.deepEqual(changes(take(() => String(Math.random())), take(() => String(Math.random()))), []);
  assert.deepEqual(changes(take(() => globalThis.window.location.href), take(() => globalThis.window.location.host)), []);
});

test('each frame of the video shows the last picture caught by then', () => {
  const at = [0, 50, 60, 1000].map((ms) => ({ at: 5000 + ms }));
  const order = schedule(at, 5000, 6100);
  assert.equal(order.length, 33);
  assert.deepEqual([order[0], order[1], order[2], order[29], order[30], order.at(-1)], [0, 0, 2, 2, 3, 3]);
  assert.deepEqual(schedule([{ at: 0 }], 0, 0), [0], 'never no frames at all');
});

test('the second view stays inside the picture, wherever it is put', () => {
  assert.equal(arrange(undefined), null);
  for (const layout of ['over', 'beside']) {
    for (const side of ['left', 'right']) {
      const { box, bezel, stage } = arrange({ path: '/join', layout, side, shownHeight: 2000 });
      assert.ok(box.x - bezel >= 0 && box.y - bezel >= 0 && box.x + box.w + bezel <= STAGE.width && box.y + box.h + bezel <= STAGE.height, `${layout} ${side}`);
      assert.equal(box.w % 2 + box.h % 2, 0);
      if (layout === 'over') assert.equal(stage, null);
      else assert.ok(side === 'right' ? stage.x + stage.w <= box.x - bezel : stage.x >= box.x + box.w + bezel, 'beside does not cover the stage');
    }
  }
});

test('the second view can leave the picture and come back', () => {
  const switches = [{ shown: false, at: 3000 }, { shown: false, at: 3500 }, { shown: true, at: 6000 }];
  assert.equal(shownWhen([], 1000), 'gte(t,0.000)');
  assert.equal(shownWhen(switches, 1000), 'between(t,0.000,2.000)+gte(t,5.000)');
  assert.equal(shownWhen(switches.slice(0, 1), 1000), 'between(t,0.000,2.000)');
  assert.equal(shownWhen([{ shown: false, at: 500 }], 1000), 'between(t,0.000,0.000)', 'hidden before the start');
});
