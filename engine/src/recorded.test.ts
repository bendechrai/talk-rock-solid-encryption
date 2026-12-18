import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CANNED, checkDemoModes, LIVE, liveMode, OPEN, RECORDED, recordedMode } from './modes.ts';
import { nearest, recordedScenes, recordedSections } from './recorded.ts';
import type { Scene } from './types.ts';

const View = () => null;
const Video = () => null;
const scene = (id: string, more: Partial<Scene> = {}): Scene => ({ id, title: id, View, steps: [], ...more });
const whole = [
  scene('title'),
  scene('join', { audienceOnly: true, steps: [{ notes: 'scan' }] }),
  scene('demo-hello', { audienceOnly: true }),
  scene('why'),
  scene('demo-1', { notes: 'live', recordedNotes: 'watch', idle: () => undefined, steps: [{ notes: 'one', build: () => undefined }] }),
  scene('thanks', { audienceOnly: true }),
];
const left = recordedScenes(whole, () => Video);

test('recorded mode leaves out audience-only scenes and shows a video for each demo', () => {
  assert.deepEqual(left.map(({ id }) => id), ['title', 'why', 'demo-1']);
  assert.equal(left[0], whole[0], 'an ordinary scene is the same scene, so the stage does not redraw it');
  const demo = left[2];
  assert.equal(demo.View, Video);
  assert.equal(demo.notes, 'watch');
  assert.equal(demo.idle, undefined);
  assert.deepEqual(demo.steps, [{ notes: 'one' }], 'the clicks and their notes stay; what they moved is not there');
  assert.equal(recordedScenes(whole, () => Video)[2], demo, 'the same scene each time it is asked for');
});

test('a place in a scene that is left out is the next one that is not, or else the one before', () => {
  assert.deepEqual(nearest(left, whole, 'why', 3), { scene: 1, step: 3 });
  assert.deepEqual(nearest(left, whole, 'join', 1), { scene: 1, step: 0 });
  assert.deepEqual(nearest(left, whole, 'thanks', 0), { scene: 2, step: Infinity });
  assert.equal(nearest(left, whole, 'nowhere', 0), null);
  assert.equal(nearest([], whole, 'join', 0), null);
});

test('sections start at their first scene that is left, and take their minutes with them when none is', () => {
  const sections = [
    { title: 'Open', start: 'title', minutes: 3 },
    { title: 'Join', start: 'join', minutes: 4 },
    { title: 'Why', start: 'why', minutes: 9, recordedMinutes: 6 },
    { title: 'Thanks', start: 'thanks', minutes: 5 },
    { title: 'Not in this cut', start: 'extra', minutes: 5 },
  ];
  assert.deepEqual(recordedSections(sections, whole, left)?.map(({ start, minutes }) => [start, minutes]), [['title', 3], ['why', 6]]);
  const early = [{ title: 'All of it', start: 'join', minutes: 4 }];
  assert.deepEqual(recordedSections(early, whole, left)?.map(({ start }) => start), ['why']);
  assert.equal(recordedSections(undefined, whole, left), undefined);
});

test('a talk with no audience can offer just live and recorded', () => {
  const pair = { modes: { live: LIVE, recorded: RECORDED }, defaultMode: 'live' };
  checkDemoModes(pair);
  assert.equal(recordedMode(pair), 'recorded');
  assert.equal(liveMode(pair), 'live');
  assert.equal(recordedMode({ modes: { live: LIVE }, defaultMode: 'live' }), undefined);
});

test('coming back from video never lands on a mode with a warning by itself', () => {
  assert.equal(liveMode({ modes: { open: OPEN, recorded: RECORDED, canned: CANNED }, defaultMode: 'recorded' }), 'canned');
  assert.equal(liveMode({ modes: { open: OPEN, recorded: RECORDED }, defaultMode: 'recorded' }), undefined);
});
