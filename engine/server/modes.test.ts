import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Hono } from 'hono';
import { CANNED, LIVE, OPEN, RECORDED, type DemoModeStatus, type DemoModes } from '../src/modes.ts';
import { Devices } from './devices.ts';
import { DemoModeState } from './modes.ts';
import { createRemote } from './remote.ts';

const config: DemoModes = { modes: { recorded: RECORDED, canned: CANNED, open: OPEN }, defaultMode: 'canned' };
const TOKEN = 'a'.repeat(32);
const file = () => join(mkdtempSync(join(tmpdir(), 'talk-modes-')), 'demo-mode.json');

/** A talk's server with modes, the presenter's cookie, and a way to hear a stream. */
async function serve(modes: DemoModeState | undefined) {
  const devices = new Devices();
  const app = new Hono().route('/device', devices.routes()).route('/remote', createRemote({ isPresenter: (c) => devices.owns(c), modes }));
  const register = async (kind: string) => (await app.request('/device', { method: 'POST', body: JSON.stringify({ kind }) })).headers.get('set-cookie')!.split(';')[0];
  const presenter = await register('stage');
  const stranger = await register('audience');
  const post = (path: string, body: unknown, cookie = '') => app.request(path, { method: 'POST', headers: { cookie }, body: JSON.stringify(body) });
  const hear = async (token: string, role: string, cookie = '') => {
    const response = await app.request(`/remote/${token}/events?role=${role}`, { headers: { cookie } });
    assert.equal(response.status, 200);
    const reader = response.body!.getReader();
    let text = '';
    /** The next event of this kind, as sent. */
    const next = async <T>(event: string): Promise<T> => {
      for (;;) {
        const match = text.match(/event: ([^\n]*)\ndata: ([^\n]*)\n(?:[^\n]*\n)*?\n/);
        if (match) {
          text = text.slice(match.index! + match[0].length);
          if (match[1] === event) return JSON.parse(match[2]) as T;
          continue;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error(`The stream ended before "${event}"`);
        text += new TextDecoder().decode(value);
      }
    };
    return { next, close: () => reader.cancel() };
  };
  return { app, presenter, stranger, post, hear };
}

test('the mode starts at the default, and says nobody chose it', () => {
  const state = new DemoModeState(config);
  assert.equal(state.mode, 'canned');
  assert.equal(state.recorded, false);
  assert.equal(state.read().chosen, false);
});

test('a chosen mode outlives a restart', () => {
  const path = file();
  new DemoModeState(config, { path }).set('recorded');
  const next = new DemoModeState(config, { path });
  assert.equal(next.mode, 'recorded');
  assert.equal(next.recorded, true);
  assert.equal(next.read().chosen, true);
});

test('a file that is broken, or names a mode the talk no longer has, gives the default', (t) => {
  t.mock.method(console, 'error', () => undefined);
  for (const text of ['{"mode": "karaoke"}', '{"mode": "toString"}', 'nonsense', 'null']) {
    const path = file();
    writeFileSync(path, text);
    assert.deepEqual([new DemoModeState(config, { path }).mode, new DemoModeState(config, { path }).read().chosen], ['canned', false], text);
  }
});

test('the talk is told of each change, and going wrong there does not stop it', async (t) => {
  const errors = t.mock.method(console, 'error', () => undefined);
  const told: string[] = [];
  const path = file();
  const state = new DemoModeState(config, { path, onChange: (mode, before) => { told.push(`${before} to ${mode}`); } });
  state.set('canned');
  state.set('open');
  state.set('open');
  assert.equal(state.set('karaoke'), false);
  assert.deepEqual(told, ['canned to open']);
  for (const onChange of [() => { throw new Error('no'); }, () => Promise.reject(new Error('no'))]) {
    const awkward = new DemoModeState(config, { path, onChange });
    assert.equal(awkward.set('recorded'), true);
    assert.equal(awkward.mode, 'recorded');
    awkward.set('open');
  }
  await new Promise((done) => setImmediate(done));
  assert.equal(errors.mock.callCount(), 4);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { mode: 'open' });
});

test('modes that make no sense stop the talk from starting', () => {
  assert.throws(() => new DemoModeState({ modes: { recorded: RECORDED }, defaultMode: 'canned' }), /default demo mode "canned"/);
  assert.throws(() => new DemoModeState({ modes: { 'Free Text': OPEN }, defaultMode: 'Free Text' }), /named with/);
});

test('anyone may ask the mode, and only the presenter may change it', async () => {
  const modes = new DemoModeState(config);
  const { app, presenter, stranger, post } = await serve(modes);
  assert.equal(((await (await app.request('/remote/mode')).json()) as DemoModeStatus).mode, 'canned');
  assert.equal((await post('/remote/mode', { mode: 'open' })).status, 403);
  assert.equal((await post('/remote/mode', { mode: 'open' }, stranger)).status, 403);
  assert.equal(modes.mode, 'canned');
  assert.equal((await post('/remote/mode', { mode: 'karaoke' }, presenter)).status, 400);
  assert.equal((await post('/remote/mode', null, presenter)).status, 400);
  const answer = await post('/remote/mode', { mode: 'open' }, presenter);
  assert.equal(answer.status, 200);
  assert.equal(((await answer.json()) as DemoModeStatus).mode, 'open');
  assert.equal(modes.mode, 'open');
  assert.deepEqual(await (await app.request('/remote/live')).json(), { follow: null, mode: 'open' });
});

test('a stage is told the mode as it joins and at each change, and passes it to its followers', async () => {
  const modes = new DemoModeState(config);
  const { presenter, post, hear } = await serve(modes);
  const stage = await hear(TOKEN, 'stage', presenter);
  const { token: follow } = await stage.next<{ token: string }>('follow');
  assert.equal((await stage.next<DemoModeStatus>('mode')).mode, 'canned');
  await post('/remote/mode', { mode: 'recorded' }, presenter);
  assert.deepEqual(await stage.next<DemoModeStatus>('mode'), modes.read());

  await post(`/remote/${TOKEN}/position`, {
    scene: 'demo-1', step: 0, at: 5, mode: 'recorded', modeSaved: true, extra: '<script>',
    video: { scene: 'demo-1', state: 'playing', time: 1.5, duration: 9, reason: 'whatever', html: '<b>' },
    videos: { ready: 1, total: 2, missing: ['demo-2', '<b>', 7] },
  }, presenter);
  const follower = await hear(follow, 'audience');
  assert.deepEqual(await follower.next('position'), {
    scene: 'demo-1', step: 0, audienceCode: false, at: 5, mode: 'recorded', modeSaved: true,
    video: { scene: 'demo-1', state: 'playing', time: 1.5, duration: 9 },
    videos: { ready: 1, total: 2, missing: ['demo-2'] },
  });
  await Promise.all([stage.close(), follower.close()]);
});

test('a paired phone asks the stage to change mode; its token does not let it tell the server', async () => {
  const modes = new DemoModeState(config);
  const { presenter, post, hear } = await serve(modes);
  const stage = await hear(TOKEN, 'stage', presenter);
  const { token: follow } = await stage.next<{ token: string }>('follow');
  assert.equal((await post(`/remote/${TOKEN}/command`, { action: 'mode', mode: 'recorded', id: 'one' })).status, 200);
  assert.deepEqual(await stage.next('command'), { action: 'mode', mode: 'recorded', id: 'one' });
  assert.equal(modes.mode, 'canned', 'the stage has to say so itself');
  assert.equal((await post(`/remote/${TOKEN}/command`, { action: 'video', do: 'replay' })).status, 200);
  assert.deepEqual(await stage.next('command'), { action: 'video', do: 'replay' });
  assert.equal((await post(`/remote/${TOKEN}/command`, { action: 'mode', mode: 'karaoke' })).status, 400);
  assert.equal((await post(`/remote/${TOKEN}/command`, { action: 'video', do: 'eject' })).status, 400);
  assert.equal((await post(`/remote/${follow}/command`, { action: 'mode', mode: 'open' })).status, 404, 'a follower gets nowhere');
  await stage.close();
});

test('a talk without modes has none of it', async () => {
  const { app, presenter, post, hear } = await serve(undefined);
  assert.equal((await app.request('/remote/mode')).status, 404);
  assert.equal((await post('/remote/mode', { mode: 'open' }, presenter)).status, 404);
  assert.deepEqual(await (await app.request('/remote/live')).json(), { follow: null });
  const stage = await hear(TOKEN, 'stage', presenter);
  await stage.next('follow');
  for (const command of [{ action: 'mode', mode: 'open' }, { action: 'video', do: 'play' }]) assert.equal((await post(`/remote/${TOKEN}/command`, command)).status, 400);
  await post(`/remote/${TOKEN}/position`, { scene: 'demo-1', step: 0, mode: 'open', at: 1, video: { scene: 'demo-1', state: 'playing' } }, presenter);
  await post(`/remote/${TOKEN}/command`, { action: 'next', id: 'one' });
  assert.deepEqual(await stage.next('command'), { action: 'next' });
  const remote = await hear(TOKEN, 'remote', presenter);
  assert.deepEqual(await remote.next('position'), { scene: 'demo-1', step: 0, audienceCode: false });
  await Promise.all([stage.close(), remote.close()]);
});

test('the end of a talk opens the demos to everyone, but not the choice of mode', async () => {
  const devices = new Devices(undefined, 'a stage key');
  const modes = new DemoModeState({ modes: { live: LIVE, recorded: RECORDED }, defaultMode: 'live' });
  const app = new Hono().route('/', createRemote({ modes, isPresenter: (c) => devices.owns(c) }));
  devices.finish();
  const answer = await app.request('/mode', { method: 'POST', body: '{"mode":"recorded"}', headers: { cookie: `talk_device=${'a'.repeat(43)}` } });
  assert.equal(answer.status, 403);
  assert.equal(modes.mode, 'live');
});
