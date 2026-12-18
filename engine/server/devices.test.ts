import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Hono } from 'hono';
import { Devices } from './devices.ts';

const KEY = 'correct horse battery';
const stageFile = () => join(mkdtempSync(join(tmpdir(), 'talk-devices-')), 'stage.json');

/** One browser, which keeps its cookie from one server to the next. */
function browser() {
  let cookie = '';
  return async (app: Hono, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return (await response.json()) as { owner?: boolean; demos?: boolean; browse?: boolean };
  };
}

/** A server on `path`, as after a restart. */
function serve(path: string, key?: string) {
  const devices = new Devices(path, key);
  return { devices, app: new Hono().route('/', devices.routes()) };
}

for (const key of [undefined, KEY]) {
  const kind = key ? 'with a stage key' : 'without a stage key';

  /** A presenter who has the stage, and someone who only follows along. */
  const begin = async (path: string) => {
    const server = serve(path, key);
    const [presenter, stranger] = [browser(), browser()];
    await presenter(server.app, 'POST', '/', { kind: 'stage' });
    if (key) await presenter(server.app, 'POST', '/claim', { key });
    await stranger(server.app, 'POST', '/', { kind: 'audience' });
    assert.equal((await presenter(server.app, 'GET', '/')).owner, true);
    assert.equal((await stranger(server.app, 'GET', '/')).demos, false);
    return { ...server, presenter, stranger };
  };

  test(`${kind}, the demos opened by the end of a talk are locked again after a restart`, async () => {
    const path = stageFile();
    const { app, devices, presenter, stranger } = await begin(path);
    devices.finish();
    assert.equal((await stranger(app, 'GET', '/')).demos, true, 'open while the talk is over');

    const next = serve(path, key);
    assert.equal((await stranger(next.app, 'GET', '/')).demos, false);
    assert.equal((await stranger(next.app, 'GET', '/')).browse, true, 'the deck stays open to read');
    assert.equal((await presenter(next.app, 'GET', '/')).owner, true);
    assert.equal((JSON.parse(readFileSync(path, 'utf8')) as { open: boolean }).open, false);
  });

  test(`${kind}, resume() locks the demos, whatever was open before the end`, async () => {
    const { app, devices, presenter, stranger } = await begin(stageFile());
    await presenter(app, 'POST', '/all/open', { open: true });
    await presenter(app, 'POST', '/all/browse', { browse: true });
    assert.equal((await stranger(app, 'GET', '/')).demos, true, 'the presenter may open them to everyone');
    devices.finish();
    devices.resume();
    assert.equal((await stranger(app, 'GET', '/')).demos, false);
    await presenter(app, 'POST', '/all/open', { open: true });
    assert.equal((await stranger(app, 'GET', '/')).demos, true, 'and open them again');
  });
}

test('closing the deck after the end does not leave the demos open for the next start', async () => {
  const path = stageFile();
  const { app, devices } = serve(path);
  await browser()(app, 'POST', '/', { kind: 'stage' });
  devices.finish();
  devices.setBrowse(false);
  assert.equal((await browser()(serve(path).app, 'GET', '/')).demos, false);
});

test('a stage file an older version saved after a talk is locked at startup', async () => {
  const path = stageFile();
  writeFileSync(path, JSON.stringify({ owners: ['someone'], open: true, browse: true, claimed: true }));
  assert.equal((await browser()(serve(path).app, 'GET', '/')).demos, false);
});

test('resume() still undoes the deck being opened to read, and nothing else', async () => {
  const { app, devices } = serve(stageFile());
  const presenter = browser();
  await presenter(app, 'POST', '/', { kind: 'stage' });
  devices.finish();
  assert.equal((await presenter(app, 'GET', '/')).browse, true);
  devices.resume();
  assert.equal((await presenter(app, 'GET', '/')).browse, false);
});

test('demos the presenter opened by hand outlive a restart only without a stage key', async () => {
  for (const key of [undefined, KEY]) {
    const path = stageFile();
    writeFileSync(path, JSON.stringify({ owners: ['someone'], open: true, browse: false, claimed: true }));
    assert.equal((await browser()(serve(path, key).app, 'GET', '/')).demos, key === undefined);
  }
});
