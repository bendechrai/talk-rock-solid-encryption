/**
 * A relay between the stage and a presenter's phone.
 *
 * The stage invents a random token and shows it as a QR code. Both sides open an event stream
 * named after that token; the stage posts where it is, the phone posts "next" or "back", and
 * this relay passes each on to the other side. The token is the only credential: without it
 * there is no stream to listen to and nowhere to send a command. Nothing here is stored, and
 * none of it touches the chat database.
 *
 * The audience can follow along too. Each channel has a second, "follow" token, worked out from
 * the first by a one-way hash, which the stage may show the room. It opens a stream that hears
 * where the stage is and nothing else, and it is not accepted anywhere a command is.
 *
 * The talk's own address works too: `/live` gives the follow token of the presenter's stage, so
 * someone who types the address instead of scanning ends up in the same place.
 */
import { createHash } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { isDemoMode } from '../src/modes.ts';
import type { DemoModeState } from './modes.ts';

type Role = 'stage' | 'remote' | 'audience';
type Send = (event: string, data: string) => void;

interface Listener {
  role: Role;
  send: Send;
}

interface Channel {
  /** The last position the stage reported, as JSON, for a phone that joins part-way through. */
  position: string | null;
  /** The last picture of a live demo the stage sent, as JSON, for someone who joins during it. */
  demo: string | null;
  /** The token that lets the audience listen to this channel. */
  follow: string;
  listeners: Set<Listener>;
  /** True when a stage listening here is one of the presenter's own browsers. */
  presented: boolean;
  /** Later channels have higher numbers. */
  opened: number;
  /** Raised each time the stage moves, so that of two presenter's stages the one being driven is the one followed. */
  moved: number;
}

const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;
const MAX_CHANNELS = 50;
const MAX_LISTENERS = 6;
/** The largest picture of a demo that will be passed on, in characters. A busy demo screen is about a tenth of this. */
const MAX_DEMO = 600_000;
/** A full room following along, with headroom. */
const MAX_AUDIENCE = 1000;

/** The follow token for a channel. It cannot be turned back into the token that controls the talk. */
function followToken(token: string): string {
  return createHash('sha256').update(`follow:${token}`).digest('base64url');
}
/** Proxies drop a stream that stays silent, so say something this often. */
const HEARTBEAT_MS = 20_000;

const ACTIONS = ['next', 'previous', 'goto', 'audience-code', 'talk'] as const;
/** Further actions for a talk with demo modes. */
const MODE_ACTIONS = ['mode', 'toggle-video', 'video'] as const;
const VIDEO_STATES = ['loading', 'playing', 'paused', 'ended', 'missing'];
const SCENE = /^[A-Za-z0-9_-]{1,64}$/;

const seconds = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 86_400 ? value : 0);

interface Place {
  scene: string;
  step: number;
}

function parsePlace(body: unknown): Place | null {
  if (typeof body !== 'object' || body === null) return null;
  const { scene, step } = body as { scene?: unknown; step?: unknown };
  if (typeof scene !== 'string' || scene.length === 0 || scene.length > 64) return null;
  if (typeof step !== 'number' || !Number.isInteger(step) || step < 0 || step > 10_000) return null;
  return { scene, step };
}

/** Where the stage is, which cut of the talk it is giving, and whether it is showing the code for following along. */
function parsePosition(body: unknown): (Place & { audienceCode: boolean; talk?: string }) | null {
  const place = parsePlace(body);
  if (!place) return null;
  const { audienceCode, talk } = body as { audienceCode?: unknown; talk?: unknown };
  return {
    ...place,
    audienceCode: audienceCode === true,
    ...(typeof talk === 'string' && /^[a-z0-9-]{1,16}$/.test(talk) ? { talk } : {}),
  };
}

/** What the stage of a talk with demo modes adds to its position: the mode, how the video is doing, and which videos it holds. */
function parseModes(body: unknown, modes: DemoModeState) {
  const { at, mode, modeSaved, video, videos } = body as { at?: unknown; mode?: unknown; modeSaved?: unknown; video?: unknown; videos?: unknown };
  const { scene, state, time, duration, reason } = (video ?? {}) as Record<string, unknown>;
  const { ready, total, missing } = (videos ?? {}) as Record<string, unknown>;
  return {
    ...(typeof at === 'number' && Number.isFinite(at) ? { at } : {}),
    ...(isDemoMode(modes.config, mode) ? { mode, modeSaved: modeSaved !== false } : {}),
    ...(typeof scene === 'string' && SCENE.test(scene) && VIDEO_STATES.includes(state as string)
      ? { video: { scene, state, time: seconds(time), duration: seconds(duration), ...(reason === 'reduced-motion' || reason === 'blocked' ? { reason } : {}) } }
      : {}),
    ...(typeof ready === 'number' && typeof total === 'number' && Array.isArray(missing)
      ? { videos: { ready: seconds(ready), total: seconds(total), missing: missing.filter((id): id is string => typeof id === 'string' && SCENE.test(id)).slice(0, 100) } }
      : {}),
  };
}

/** Told when a stream opens; returns what to call when it closes. */
type OnListener = (c: Context, role: Role) => () => void;

export interface RemoteOptions {
  onListener?: OnListener;
  /** Whether the caller is one of the presenter's own browsers. Without it, nobody is. */
  isPresenter?: (c: Context) => boolean;
  /** Told when a presenter's stage reaches the last slide of the talk. */
  onFinished?: () => void;
  /** Told when a presenter's stage moves back off the last slide after reaching it, as in a rehearsal. */
  onResumed?: () => void;
  /** The talk's demo mode, if it has modes. Adds `/mode`, which anyone may read and only the presenter may change. */
  modes?: DemoModeState;
}

export function createRemote({ onListener, isPresenter, onFinished, onResumed, modes }: RemoteOptions = {}): Hono {
  const channels = new Map<string, Channel>();
  let opened = 0;
  /** Whether a presenter's stage is on the last slide, as far as this server has heard. */
  let atEnd = false;
  /** The same channels, by their follow token. */
  const followed = new Map<string, Channel>();
  const remote = new Hono();

  const broadcast = (channel: Channel, event: string, data: string, to: Role[]) => {
    for (const listener of channel.listeners) {
      if (to.includes(listener.role)) listener.send(event, data);
    }
  };

  const count = (channel: Channel, role: Role) => [...channel.listeners].filter((l) => l.role === role).length;

  /** The presenter's devices hear who is connected. The audience is not told. */
  const presence = (channel: Channel) => {
    const data = { stages: count(channel, 'stage'), remotes: count(channel, 'remote'), audience: count(channel, 'audience') };
    broadcast(channel, 'presence', JSON.stringify(data), ['stage', 'remote']);
  };

  /** A channel exists only while someone is listening to it. */
  const existing = (c: Context): Channel | undefined => channels.get(c.req.param('token') ?? '');

  // The talk the presenter is giving, if there is one, for the room to follow. Registered before the
  // token routes; "live" is too short to be a token in any case.
  remote.get('/live', (c) => {
    let found: Channel | undefined;
    for (const channel of channels.values()) {
      if (!channel.presented || count(channel, 'stage') === 0) continue;
      if (!found || channel.moved > found.moved || (channel.moved === found.moved && channel.opened > found.opened)) found = channel;
    }
    return c.json({ follow: found?.follow ?? null, ...(modes ? { mode: modes.mode } : {}) });
  });

  if (modes) {
    // Every open stage hears of a change from here, and tells its own notes, phones and followers.
    modes.watch((status) => {
      for (const channel of channels.values()) broadcast(channel, 'mode', JSON.stringify(status), ['stage']);
    });
    remote.get('/mode', (c) => {
      c.header('cache-control', 'no-store');
      return c.json(modes.read());
    });
    // A token is not enough here, only one of the presenter's own browsers. A paired phone asks the
    // stage with a command, as it does for everything else, and the stage asks here.
    remote.post('/mode', async (c) => {
      if (!isPresenter?.(c)) return c.json({ error: 'Presenter only' }, 403);
      const body: unknown = await c.req.json().catch(() => null);
      if (!modes.set((body as { mode?: unknown } | null)?.mode)) return c.json({ error: `mode must be one of ${Object.keys(modes.config.modes).join(', ')}` }, 400);
      return c.json(modes.read());
    });
  }

  remote.get('/:token/events', (c) => {
    const token = c.req.param('token');
    const role = c.req.query('role');
    if (!TOKEN.test(token)) return c.json({ error: 'Invalid token' }, 400);
    if (role !== 'stage' && role !== 'remote' && role !== 'audience') {
      return c.json({ error: 'role must be stage, remote or audience' }, 400);
    }

    // The audience comes in by the follow token, which reaches a channel only for listening.
    let channel = role === 'audience' ? followed.get(token) : channels.get(token);
    if (!channel) {
      // Only a stage opens a channel, so a phone with a stale or guessed token gets nowhere.
      if (role !== 'stage') return c.json({ error: 'No stage is using this token' }, 404);
      if (channels.size >= MAX_CHANNELS) return c.json({ error: 'Too many remotes in use' }, 503);
      channel = { position: null, demo: null, follow: followToken(token), listeners: new Set(), presented: false, opened: ++opened, moved: 0 };
      channels.set(token, channel);
      followed.set(channel.follow, channel);
    }
    const joined = channel;
    if (role === 'audience') {
      if (count(joined, 'audience') >= MAX_AUDIENCE) return c.json({ error: 'Too many people following' }, 503);
    } else if (joined.listeners.size - count(joined, 'audience') >= MAX_LISTENERS) {
      return c.json({ error: 'Too many devices on this token' }, 503);
    }

    // A stage that asks to keep to itself (an audit's) is never the one the room is sent to.
    if (role === 'stage' && c.req.query('solo') !== '1' && isPresenter?.(c)) joined.presented = true;
    const gone = onListener?.(c, role);
    c.header('X-Accel-Buffering', 'no');
    return streamSSE(c, async (stream) => {
      const listener: Listener = {
        role,
        send: (event, data) => void stream.writeSSE({ event, data }).catch(() => undefined),
      };
      const leave = () => {
        if (!joined.listeners.delete(listener)) return;
        gone?.();
        if (joined.listeners.size === 0) {
          // Compare before deleting: a stage may have opened this token again since.
          for (const [key, value] of channels) if (value === joined) channels.delete(key);
          if (followed.get(joined.follow) === joined) followed.delete(joined.follow);
        } else presence(joined);
      };
      stream.onAbort(leave);

      joined.listeners.add(listener);
      if (role === 'stage') listener.send('follow', JSON.stringify({ token: joined.follow }));
      if (role === 'stage' && modes) listener.send('mode', JSON.stringify(modes.read()));
      if (joined.position) listener.send('position', joined.position);
      if (role === 'audience' && joined.demo) listener.send('demo', joined.demo);
      presence(joined);

      try {
        while (!stream.aborted && !stream.closed) {
          await stream.sleep(HEARTBEAT_MS);
          await stream.writeSSE({ event: 'ping', data: '' });
        }
      } finally {
        leave();
      }
    });
  });

  remote.post('/:token/position', async (c) => {
    const channel = existing(c);
    if (!channel) return c.json({ error: 'Unknown token' }, 404);
    const body: unknown = await c.req.json().catch(() => null);
    const position = parsePosition(body);
    if (!position) return c.json({ error: 'position must be { scene, step }' }, 400);
    if (isPresenter?.(c)) {
      if ((body as { finished?: unknown }).finished === true) {
        atEnd = true;
        onFinished?.();
      } else if (atEnd) {
        atEnd = false;
        onResumed?.();
      }
    }
    const before = channel.position === null ? null : parsePlace(JSON.parse(channel.position));
    if (before && (before.scene !== position.scene || before.step !== position.step)) channel.moved = ++opened;
    channel.position = JSON.stringify(modes ? { ...position, ...parseModes(body, modes) } : position);
    broadcast(channel, 'position', channel.position, ['remote', 'audience']);
    return c.json({ ok: true });
  });

  // What a live demo looks like on stage, for the audience to watch. It is markup to look at:
  // nothing on a follower's screen is wired to the demo, and they never reach the demo's API.
  remote.post('/:token/demo', async (c) => {
    const channel = existing(c);
    if (!channel) return c.json({ error: 'Unknown token' }, 404);
    const body: unknown = await c.req.json().catch(() => null);
    const { scene, html } = (body ?? {}) as { scene?: unknown; html?: unknown };
    if (typeof scene !== 'string' || scene.length === 0 || scene.length > 64) return c.json({ error: 'demo needs { scene, html }' }, 400);
    if (typeof html !== 'string' || html.length > MAX_DEMO) return c.json({ error: 'demo is too large' }, 413);
    channel.demo = JSON.stringify({ scene, html });
    broadcast(channel, 'demo', channel.demo, ['audience']);
    return c.json({ ok: true });
  });

  remote.post('/:token/command', async (c) => {
    const channel = existing(c);
    if (!channel) return c.json({ error: 'Unknown token' }, 404);
    const body: unknown = await c.req.json().catch(() => null);
    const action = (body as { action?: unknown } | null)?.action;
    const actions: readonly string[] = modes ? [...ACTIONS, ...MODE_ACTIONS] : ACTIONS;
    if (typeof action !== 'string' || !actions.includes(action)) {
      return c.json({ error: modes ? `action must be one of ${actions.join(', ')}` : 'action must be next, previous, goto, audience-code or talk' }, 400);
    }
    // The notes window sends some commands twice, once this way and once straight to the stage; this tells the stage so.
    const { id } = body as { id?: unknown };
    const tag = modes && typeof id === 'string' && SCENE.test(id) ? { id } : {};
    if (action === 'goto') {
      const place = parsePlace(body);
      if (!place) return c.json({ error: 'goto needs { scene, step }' }, 400);
      broadcast(channel, 'command', JSON.stringify({ action, ...place, ...tag }), ['stage']);
    } else if (action === 'talk') {
      // Which cut of the talk to give. The stage knows the names; here it only has to look like one.
      const talk = (body as { talk?: unknown }).talk;
      if (typeof talk !== 'string' || !/^[a-z0-9-]{1,16}$/.test(talk)) return c.json({ error: 'talk needs { talk }' }, 400);
      broadcast(channel, 'command', JSON.stringify({ action, talk, ...tag }), ['stage']);
    } else if (action === 'mode') {
      const { mode } = body as { mode?: unknown };
      if (!modes || !isDemoMode(modes.config, mode)) return c.json({ error: 'mode needs { mode }, one the talk has' }, 400);
      broadcast(channel, 'command', JSON.stringify({ action, mode, ...tag }), ['stage']);
    } else if (action === 'video') {
      const verb = (body as { do?: unknown }).do;
      if (verb !== 'play' && verb !== 'pause' && verb !== 'replay') return c.json({ error: 'video needs { do }: play, pause or replay' }, 400);
      broadcast(channel, 'command', JSON.stringify({ action, do: verb, ...tag }), ['stage']);
    } else {
      broadcast(channel, 'command', JSON.stringify({ action, ...tag }), ['stage']);
    }
    return c.json({ ok: true });
  });

  return remote;
}
