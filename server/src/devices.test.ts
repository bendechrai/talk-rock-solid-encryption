import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from './app.ts';
import { Database } from './db.ts';
import { Devices } from '@talk/engine/server';

/** A browser: it keeps the cookie it is given and sends it back. */
function browser(app: ReturnType<typeof createApp>) {
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> | null };
  };
  return { call, load: (kind: string) => call('POST', '/api/device', { kind }) };
}

test('devices: nothing is locked until a stage has been opened', async () => {
  const app = createApp(new Database());
  assert.equal((await browser(app).call('GET', '/api/users')).status, 200);
  // Someone following along does not become the presenter by arriving first.
  const early = browser(app);
  assert.equal((await early.load('audience')).body?.owner, false);
  assert.equal((await early.call('GET', '/api/users')).status, 200);
});

test('devices: the first stage owns the demos, and decides who else may use them', async () => {
  const app = createApp(new Database());
  const stage = browser(app);
  const guest = browser(app);

  assert.deepEqual((await stage.load('stage')).body && { owner: true, demos: true }, { owner: true, demos: true });
  const arrived = (await guest.load('audience')).body;
  assert.equal(arrived?.owner, false);
  assert.equal(arrived?.demos, false);

  // A second browser opening the stage later does not take it over, and a reload keeps it.
  assert.equal((await browser(app).load('stage')).body?.owner, false);
  assert.equal((await stage.load('stage')).body?.owner, true);

  assert.equal((await stage.call('GET', '/api/admin/database')).status, 200);
  assert.equal((await guest.call('GET', '/api/users')).status, 403);
  assert.equal((await guest.call('POST', '/api/v1/conversations/1/messages', { sender: '1', content: 'hi' })).status, 403);
  assert.equal((await browser(app).call('POST', '/api/admin/reset')).status, 403);
  // The rest of the talk stays open to them.
  assert.equal((await guest.call('GET', '/api/health')).status, 200);

  // Only the presenter sees the list or changes it.
  assert.equal((await guest.call('GET', '/api/device/all')).status, 403);
  assert.equal((await guest.call('POST', '/api/device/all/open', { open: true })).status, 403);
  assert.equal((await guest.call('POST', `/api/device/all/${arrived?.id}`, { demos: true })).status, 403);

  // The guest is listed once the presenter has let it in.
  assert.equal((await stage.call('POST', `/api/device/all/${arrived?.id}`, { demos: true })).status, 200);
  assert.equal((await guest.call('GET', '/api/users')).status, 200);
  const listed = (await stage.call('GET', '/api/device/all')).body?.devices as { id: string; owner: boolean; demos: boolean; you: boolean }[];
  assert.deepEqual(listed.find((d) => d.id === arrived?.id), { ...listed.find((d) => d.id === arrived?.id), owner: false, demos: true, you: false });
  assert.equal(listed.find((d) => d.you)?.owner, true);

  assert.equal((await stage.call('POST', `/api/device/all/${arrived?.id}`, { demos: false })).status, 200);
  assert.equal((await guest.call('GET', '/api/users')).status, 403);

  assert.equal((await stage.call('POST', '/api/device/all/open', { open: true })).status, 200);
  assert.equal((await browser(app).call('GET', '/api/users')).status, 200);
});

test('devices: the record survives a restart, and the stage key adds a presenter', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'talk-devices-')), 'stage.json');
  const first = createApp(new Database(), new Devices(file));
  const stage = browser(first);
  await stage.load('stage');

  // A new process reading the same file: the stage is still taken.
  const second = createApp(new Database(), new Devices(file));
  const guest = browser(second);
  assert.equal((await guest.load('stage')).body?.owner, false);
  assert.equal((await guest.call('GET', '/api/users')).status, 403);

  assert.equal((await guest.call('POST', '/api/device/claim', { key: 'guess' })).status, 403);
  const { key } = JSON.parse(readFileSync(file, 'utf8')) as { key: string };
  assert.equal((await guest.call('POST', '/api/device/claim', { key })).body?.owner, true);
  assert.equal((await guest.call('GET', '/api/users')).status, 200);
});

test('devices: a browser let in by the stage key does not take the presenter\'s place', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'talk-devices-'));
  const path = join(dir, 'stage.json');
  const app = createApp(new Database(), new Devices(path));
  const { key } = JSON.parse(readFileSync(path, 'utf8')) as { key: string };

  // An audit arrives first, with the key.
  const audit = browser(app);
  await audit.load('presenter');
  assert.equal((await audit.call('POST', '/api/device/claim', { key })).body?.owner, true);

  // The presenter opens the stage afterwards, and is still the first stage.
  const stage = browser(app);
  assert.equal((await stage.load('stage')).body?.owner, true);
  assert.equal((await browser(app).load('stage')).body?.owner, false);
});

test('devices: the presenter can make another screen a presenter too, and take it back', async () => {
  const app = createApp(new Database());
  const stage = browser(app);
  const second = browser(app);
  await stage.load('stage');
  const arrived = (await second.load('stage')).body;
  assert.equal(arrived?.owner, false);

  // Only a presenter can, and not on the screen they are using.
  assert.equal((await second.call('POST', `/api/device/all/${arrived?.id}`, { owner: true })).status, 403);
  const mine = (await stage.call('GET', '/api/device')).body;
  assert.equal((await stage.call('POST', `/api/device/all/${mine?.id}`, { owner: false })).status, 400);

  assert.equal((await stage.call('POST', `/api/device/all/${arrived?.id}`, { owner: true })).status, 200);
  assert.deepEqual((await second.call('GET', '/api/device')).body, { id: arrived?.id, owner: true, demos: true, browse: false });
  assert.equal((await second.call('GET', '/api/device/all')).status, 200);

  assert.equal((await stage.call('POST', `/api/device/all/${arrived?.id}`, { owner: false })).status, 200);
  assert.equal((await second.call('GET', '/api/users')).status, 403);
});

test('devices: the deck opens to read when the presenter reaches the last slide, and can be closed again', async () => {
  const app = createApp(new Database());
  const stage = browser(app);
  const guest = browser(app);
  await stage.load('stage');
  assert.equal((await guest.load('stage')).body?.browse, false);

  const token = 'abcdefghijklmnopqrstuv';
  const abort = new AbortController();
  await app.request(`/api/remote/${token}/events?role=stage`, { signal: abort.signal });
  // A visitor cannot open it by claiming to have finished.
  await guest.call('POST', `/api/remote/${token}/position`, { scene: 'meta-thanks', step: 0, finished: true });
  assert.equal((await guest.call('GET', '/api/device')).body?.browse, false);

  await stage.call('POST', `/api/remote/${token}/position`, { scene: 'meta-thanks', step: 0, finished: true });
  assert.equal((await guest.call('GET', '/api/device')).body?.browse, true);

  assert.equal((await guest.call('POST', '/api/device/all/browse', { browse: false })).status, 403);
  assert.equal((await stage.call('POST', '/api/device/all/browse', { browse: false })).status, 200);
  assert.equal((await guest.call('GET', '/api/device')).body?.browse, false);
  abort.abort();
});

test('devices: an automated browser that loads the stage first does not become the presenter', async () => {
  const app = createApp(new Database());
  const load = async (userAgent: string) => {
    const response = await app.request('/api/device', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': userAgent },
      body: JSON.stringify({ kind: 'stage' }),
    });
    return (await response.json()) as { owner: boolean };
  };

  assert.equal((await load('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/130.0.0.0 Safari/537.36')).owner, false);
  assert.equal((await load('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).owner, false);
  assert.equal((await load('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15')).owner, true);
});

test('devices: with a stage key set, only the key makes a presenter, and it takes the talk back', async () => {
  const app = createApp(new Database(), new Devices(undefined, 'correct horse battery'));
  const claim = (who: ReturnType<typeof browser>, key: string, takeover = true) => who.call('POST', '/api/device/claim', { key, takeover });

  // Arriving first gets nothing, and the demos are locked before anyone presents.
  const first = browser(app);
  assert.equal((await first.load('stage')).body?.owner, false);
  assert.equal((await first.call('GET', '/api/users')).status, 403);

  const me = browser(app);
  await me.load('stage');
  assert.equal((await claim(me, 'wrong')).status, 403);
  assert.equal((await claim(me, 'correct horse battery')).body?.owner, true);
  assert.equal((await me.call('GET', '/api/users')).status, 200);

  // A second laptop takes over with the key, and the first is a visitor again.
  const laptop = browser(app);
  await laptop.load('stage');
  assert.equal((await claim(laptop, 'correct horse battery')).body?.owner, true);
  assert.equal((await me.call('GET', '/api/device')).body?.owner, false);
  // Without `takeover` (the audits) nobody is pushed out.
  assert.equal((await claim(me, 'correct horse battery', false)).body?.owner, true);
  assert.equal((await laptop.call('GET', '/api/device')).body?.owner, true);
});

test('devices: guesses at the stage key are cut off', async () => {
  const app = createApp(new Database(), new Devices(undefined, 'correct horse battery'));
  const guesser = browser(app);
  await guesser.load('stage');
  for (let i = 0; i < 5; i++) assert.equal((await guesser.call('POST', '/api/device/claim', { key: `guess ${i}` })).status, 403);
  // After that even the right key is turned away until the minute is up.
  assert.equal((await guesser.call('POST', '/api/device/claim', { key: 'correct horse battery' })).status, 429);
});

test('devices: the demos open to everyone when the talk ends, and close when the presenter next gives the key', async () => {
  const app = createApp(new Database(), new Devices(undefined, 'correct horse battery'));
  const me = browser(app);
  const guest = browser(app);
  await me.load('stage');
  await guest.load('stage');
  await me.call('POST', '/api/device/claim', { key: 'correct horse battery', takeover: true });
  assert.equal((await guest.call('GET', '/api/users')).status, 403);

  const token = 'abcdefghijklmnopqrstuv';
  const abort = new AbortController();
  await app.request(`/api/remote/${token}/events?role=stage`, { signal: abort.signal });
  await me.call('POST', `/api/remote/${token}/position`, { scene: 'meta-thanks', step: 0, finished: true });
  assert.equal((await guest.call('GET', '/api/users')).status, 200);
  assert.equal((await guest.call('GET', '/api/device')).body?.demos, true);

  // A wrong key closes nothing; the right one does, whoever already holds the stage.
  await guest.call('POST', '/api/device/claim', { key: 'guess' });
  assert.equal((await guest.call('GET', '/api/users')).status, 200);
  await me.call('POST', '/api/device/claim', { key: 'correct horse battery' });
  assert.equal((await guest.call('GET', '/api/users')).status, 403);
  assert.equal((await me.call('GET', '/api/users')).status, 200);
  abort.abort();
});

test('devices: the demos close again when the presenter steps back from the last slide', async () => {
  const app = createApp(new Database(), new Devices(undefined, 'correct horse battery'));
  const me = browser(app);
  const guest = browser(app);
  await me.load('stage');
  await guest.load('stage');
  await me.call('POST', '/api/device/claim', { key: 'correct horse battery', takeover: true });

  const token = 'abcdefghijklmnopqrstuv';
  const abort = new AbortController();
  await app.request(`/api/remote/${token}/events?role=stage`, { signal: abort.signal });
  await me.call('POST', `/api/remote/${token}/position`, { scene: 'meta-thanks', step: 0, finished: true });
  assert.equal((await guest.call('GET', '/api/users')).status, 200);

  // A visitor cannot close them by claiming to have stepped back.
  await guest.call('POST', `/api/remote/${token}/position`, { scene: 'meta-recap', step: 0 });
  assert.equal((await guest.call('GET', '/api/users')).status, 200);

  await me.call('POST', `/api/remote/${token}/position`, { scene: 'meta-recap', step: 0 });
  assert.equal((await guest.call('GET', '/api/users')).status, 403);
  assert.equal((await guest.call('GET', '/api/device')).body?.browse, false);
  assert.equal((await me.call('GET', '/api/users')).status, 200);
  abort.abort();
});
