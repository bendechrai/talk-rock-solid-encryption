import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CANNED, OPEN, RECORDED, type ChooseResult, type DemoModes, type DemoModeStatus } from '../modes.ts';
import { once } from './localLink.ts';
import { ModeKeeper, type KeeperOptions, type Remembered } from './modeKeeper.ts';

const modes: DemoModes = { modes: { recorded: RECORDED, canned: CANNED, open: OPEN }, defaultMode: 'canned' };
const status = (mode: string, change = 0, chosen = true, run = 'a'): DemoModeStatus => ({ mode, chosen, run, change });
const gone: ChooseResult = { ok: false, refused: false, problem: 'gone' };
const settle = (ms = 0) => new Promise((done) => setTimeout(done, ms));

/** A stage and the tab's memory, with a server that can be taken away. */
function stage(options: Partial<KeeperOptions> = {}, remembered: Remembered | null = null) {
  const tab = { remembered };
  const server = { up: true, now: status('canned', 0, false), told: [] as string[] };
  const keeper = new ModeKeeper({
    modes, initial: null, retryMs: 5,
    load: () => tab.remembered,
    save: (next) => { tab.remembered = next; },
    send: async (mode) => {
      if (!server.up) return gone;
      server.told.push(mode);
      server.now = status(mode, server.now.change + 1, true, server.now.run);
      return { ok: true, status: server.now };
    },
    ...options,
  });
  return { keeper, server, tab };
}

test('the stage starts in the mode the server has, or the default', () => {
  assert.deepEqual(stage().keeper.read(), { mode: 'canned', saved: true });
  assert.deepEqual(stage({ initial: status('recorded') }).keeper.read(), { mode: 'recorded', saved: true });
  assert.deepEqual(stage({ initial: status('karaoke') }).keeper.read(), { mode: 'canned', saved: true });
});

test('choosing takes effect at once, and the server hears after', async () => {
  const { keeper, server, tab } = stage();
  keeper.choose('recorded');
  assert.deepEqual(keeper.read(), { mode: 'recorded', saved: false });
  await settle();
  assert.deepEqual(keeper.read(), { mode: 'recorded', saved: true });
  assert.deepEqual(server.told, ['recorded']);
  assert.deepEqual(tab.remembered, { mode: 'recorded', untold: false });
  keeper.choose('karaoke');
  assert.equal(keeper.read().mode, 'recorded');
});

test('with no server the stage still changes, holds to it, and tells the server when it is back', async () => {
  const { keeper, server, tab } = stage();
  server.up = false;
  keeper.choose('recorded');
  await settle(20);
  assert.deepEqual(keeper.read(), { mode: 'recorded', saved: false });
  assert.deepEqual(tab.remembered, { mode: 'recorded', untold: true }, 'a reload would keep it too');
  assert.deepEqual(stage({ initial: status('canned') }, tab.remembered).keeper.read(), { mode: 'recorded', saved: false });
  server.up = true;
  server.now = status('canned', 4);
  keeper.heard(server.now);
  assert.equal(keeper.read().mode, 'recorded', 'what the server had does not undo it');
  await settle(20);
  assert.deepEqual(keeper.read(), { mode: 'recorded', saved: true });
  assert.deepEqual(server.told, ['recorded']);
});

test('a server that restarted and forgot is reminded, and one that remembers is followed', async () => {
  const { keeper, server } = stage({ initial: status('canned') });
  keeper.choose('recorded');
  await settle();
  server.now = status('canned', 0, false, 'b');
  keeper.heard(server.now);
  await settle();
  assert.deepEqual(keeper.read(), { mode: 'recorded', saved: true });
  assert.equal(server.now.mode, 'recorded');
  keeper.heard(status('open', 9, true, 'b'));
  assert.deepEqual(keeper.read(), { mode: 'open', saved: true }, 'changed on the admin page');
  assert.deepEqual(stage({ initial: status('canned', 0, false) }, { mode: 'recorded', untold: false }).keeper.read(), { mode: 'recorded', saved: false }, 'on a reload too');
});

test('of two changes that cross, the one the server took last stands', async () => {
  let answer: (result: ChooseResult) => void = () => undefined;
  const { keeper } = stage({ send: () => new Promise((done) => { answer = done; }) });
  keeper.choose('recorded');
  keeper.heard(status('open', 2));
  assert.equal(keeper.read().mode, 'recorded');
  answer({ ok: true, status: status('recorded', 1) });
  await settle();
  assert.deepEqual(keeper.read(), { mode: 'open', saved: true });

  // The same, but what was heard came from before the server restarted.
  keeper.choose('canned');
  answer({ ok: true, status: status('canned', 1, true, 'b') });
  await settle();
  assert.deepEqual(keeper.read(), { mode: 'canned', saved: true });
});

test('changing again while the server is being told sends the last choice', async () => {
  const { keeper, server } = stage();
  keeper.choose('recorded');
  keeper.choose('open');
  await settle();
  assert.equal(server.now.mode, 'open');
  assert.deepEqual(keeper.read(), { mode: 'open', saved: true });
});

test('the V key goes to video, and back to the live mode it came from', async () => {
  const { keeper } = stage();
  keeper.toggle();
  assert.equal(keeper.read().mode, 'recorded');
  keeper.toggle();
  assert.equal(keeper.read().mode, 'canned');
  keeper.choose('open');
  keeper.toggle();
  keeper.toggle();
  assert.equal(keeper.read().mode, 'open');
  const reloaded = stage({ initial: status('recorded') }).keeper;
  reloaded.toggle();
  assert.equal(reloaded.read().mode, 'canned');
  await settle();
});

test('an audit keeps to its own mode and tells nobody', async () => {
  const { keeper, server, tab } = stage({ fixed: 'recorded' });
  keeper.heard(status('open'));
  keeper.choose('canned');
  keeper.adopt('canned');
  await settle();
  assert.deepEqual(keeper.read(), { mode: 'recorded', saved: true });
  assert.deepEqual(server.told, []);
  assert.equal(tab.remembered, null);
});

test('a command that arrives by two ways is obeyed once', () => {
  const fresh = once(2);
  assert.deepEqual(['a', 'a', 'b', 'a', 'c', 'c'].map((id) => fresh({ id, action: 'next' })), [true, false, true, false, true, false]);
  assert.ok(fresh({ action: 'next' }) && fresh({ action: 'next' }), 'one with no id is always obeyed');
});
