import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PRESET, MIN_SIZE, mend, moved, PRESETS, resized, WIDGETS, type WidgetId } from './layout.ts';

const box = { x: 10, y: 10, w: 30, h: 20 };

test('every preset places every box on the board', () => {
  for (const [name, preset] of Object.entries(PRESETS)) {
    for (const id of Object.keys(WIDGETS) as WidgetId[]) {
      const f = preset.frames[id];
      assert.ok(f, `${name} has ${id}`);
      assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.w <= 100 && f.y + f.h <= 100, `${name}: ${id} fits`);
    }
    assert.equal(new Set(preset.order).size, Object.keys(WIDGETS).length, `${name} stacks every box once`);
  }
});

test("the default is Ben's: notes full height on the right, current slide big on the left", () => {
  const { frames } = PRESETS[DEFAULT_PRESET];
  assert.equal(frames.notes.h, 100);
  assert.equal(frames.notes.x + frames.notes.w, 100);
  assert.equal(frames.current.x, 0);
  assert.ok(frames.current.w * frames.current.h > frames.next.w * frames.next.h * 4);
  assert.ok(frames.next.y > frames.current.y && frames.next.x === 0);
});

test('moving keeps a box on the board', () => {
  assert.deepEqual(moved(box, 5, -3), { ...box, x: 15, y: 7 });
  assert.deepEqual(moved(box, -50, 200), { ...box, x: 0, y: 80 });
});

test('pulling an edge resizes from that edge only', () => {
  assert.deepEqual(resized(box, 'e', 10, 99), { ...box, w: 40 });
  assert.deepEqual(resized(box, 's', 99, -5), { ...box, h: 15 });
  assert.deepEqual(resized(box, 'w', -4, 0), { ...box, x: 6, w: 34 });
  assert.deepEqual(resized(box, 'ne', 5, -6), { ...box, y: 4, h: 26, w: 35 });
});

test('a box never shrinks below the minimum or grows off the board', () => {
  assert.equal(resized(box, 'e', -100, 0).w, MIN_SIZE);
  assert.equal(resized(box, 'n', 0, 100).h, MIN_SIZE);
  assert.equal(resized(box, 'se', 200, 200).w, 90);
  assert.equal(resized(box, 'nw', -200, -200).x, 0);
});

test('a saved layout that is broken or from another version is mended', () => {
  assert.equal(mend(null), null);
  assert.equal(mend({ layout: 'nope' }), null);
  const mended = mend({ preset: 'gone', layout: { frames: { notes: { x: 90, y: 0, w: 30, h: 100 } }, order: ['notes', 'bogus'] } });
  assert.ok(mended);
  assert.equal(mended.preset, null);
  assert.equal(mended.layout.frames.notes.x, 70);
  assert.deepEqual(mended.layout.frames.current, PRESETS[DEFAULT_PRESET].frames.current);
  assert.equal(mended.layout.order[0], 'notes');
  assert.equal(mended.layout.order.length, 4);
});
