import assert from 'node:assert/strict';
import { test } from 'node:test';
import { videoFile, videoOrder, VideoShelf } from './videoShelf.ts';

const settle = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const answer = (type: string, status = 200) => new Response('x', { status, headers: { 'content-type': type } });

/** A shelf, and the server it asks. */
function shelf(have: (url: string) => Response) {
  const asked: string[] = [];
  const made = new VideoShelf(async (url) => { asked.push(url); return have(url); }, 5);
  return { made, asked };
}

test('every video of the cut is fetched, in order, and played from memory', async () => {
  const { made, asked } = shelf((url) => answer(url.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg'));
  assert.equal(made.source('demo-1').video, videoFile('demo-1'), 'from the server until it is here');
  made.want(['demo-2', 'demo-1']);
  await settle(10);
  assert.deepEqual(asked, ['/demos/demo-2.mp4', '/demos/demo-2.jpg', '/demos/demo-1.mp4', '/demos/demo-1.jpg']);
  assert.deepEqual(made.readiness(), { ready: 2, total: 2, missing: [] });
  assert.match(made.source('demo-1').video, /^blob:/);
  made.want(['demo-1', 'demo-2']);
  await settle();
  assert.equal(asked.length, 4, 'nothing is fetched twice');
});

test('a video that is not there is named, and looked for again', async () => {
  let recorded = false;
  // A dev server answers with the talk's own page.
  const { made } = shelf((url) => (url.includes('demo-2') && !recorded ? answer('text/html') : answer(url.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg')));
  made.want(['demo-1', 'demo-2']);
  await settle(2);
  assert.deepEqual(made.readiness(), { ready: 1, total: 2, missing: ['demo-2'] });
  recorded = true;
  await settle(30);
  assert.deepEqual(made.readiness(), { ready: 2, total: 2, missing: [] });
});

test('a server that is away is tried again, and its videos are not called missing', async () => {
  let up = false;
  const made = new VideoShelf(async (url) => { if (!up) throw new TypeError('fetch failed'); return answer(url.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg'); }, 5);
  made.want(['demo-1']);
  await settle(2);
  assert.deepEqual(made.readiness(), { ready: 0, total: 1, missing: [] });
  up = true;
  await settle(30);
  assert.equal(made.readiness().ready, 1);
});

test('the next video comes first', () => {
  const demos = [{ id: 'demo-1', at: 2 }, { id: 'demo-2', at: 5 }, { id: 'demo-3', at: 9 }];
  assert.deepEqual(videoOrder(demos, 4), ['demo-2', 'demo-3', 'demo-1']);
  assert.deepEqual(videoOrder(demos, 5), ['demo-2', 'demo-3', 'demo-1']);
});
