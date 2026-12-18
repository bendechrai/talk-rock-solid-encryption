/**
 * The line between the stage and a presenter's phone. Both sides open an event stream on the
 * server named after a random token; see `server/src/remote.ts` for the relay. The audience can
 * follow on a second token that only listens.
 */
import type { DemoModeStatus } from '../modes.ts';

export interface RemotePosition {
  /** A scene id, as in the address bar. */
  scene: string;
  step: number;
  /** True while the stage is showing the room the code for following along. */
  audienceCode?: boolean;
  /** Which cut of the talk the stage is giving, so the notes and followers show the same one. */
  talk?: string;
  /** True on the last slide. A presenter's stage reaching it opens the deck for visitors to read afterwards. */
  finished?: boolean;
  // The rest is only for a talk with demo modes.
  /** The mode the stage is in. */
  mode?: string;
  /** False while the stage has changed mode and has not been able to tell the server. */
  modeSaved?: boolean;
  /** How the video on stage is doing, when there is one. */
  video?: VideoReport;
  videos?: VideoReadiness;
  /** When the stage sent this, by its own clock, so a late copy can be told from a fresh one. */
  at?: number;
}

/** A demo's video, as the stage is playing it. */
export interface VideoReport {
  scene: string;
  /** `missing`: there is no video, or this browser cannot play it. */
  state: 'loading' | 'playing' | 'paused' | 'ended' | 'missing';
  /** Seconds in, when this was sent. */
  time: number;
  duration: number;
  /** Why it did not start by itself. */
  reason?: 'reduced-motion' | 'blocked';
  /** When this browser heard it, by `performance.now()`. Never sent. */
  heard?: number;
}

/** Which of the cut's videos the stage already holds, and so can play with no server and no network. */
export interface VideoReadiness {
  ready: number;
  total: number;
  /** The scenes whose video the server does not have. */
  missing: string[];
}

export type VideoAction = 'play' | 'pause' | 'replay';

export type RemoteCommand = { id?: string } & (
  | { action: 'next' }
  | { action: 'previous' }
  | { action: 'goto'; scene: string; step: number }
  /** Show or hide the code the audience scans to follow along. */
  | { action: 'audience-code' }
  /** Give a different cut of the talk. */
  | { action: 'talk'; talk: string }
  /** Give the demos another way. */
  | { action: 'mode'; mode: string }
  /** Video in place of the demos, or back to live if it is video already. */
  | { action: 'toggle-video' }
  /** Work the video on stage. */
  | { action: 'video'; do: VideoAction }
);

export interface Presence {
  stages: number;
  /** Phones and notes windows. */
  remotes: number;
  /** People following along. */
  audience: number;
}

export type Role = 'stage' | 'remote' | 'audience';

const PARAM = 'remote';
const FOLLOW = 'follow';

/** 192 random bits, written so they survive a URL. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}

/** The address a phone opens to become the remote for this token. */
export function remoteUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}?${PARAM}=${token}`;
}

export function tokenFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get(PARAM);
}

/** The address the audience opens to follow the talk on their own screen. */
export function followUrl(follow: string): string {
  return `${window.location.origin}${window.location.pathname}?${FOLLOW}=${follow}`;
}

export function followFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get(FOLLOW);
}

/** The address to type in place of scanning: the talk's own, with nothing after it. */
export function typedAddress(): string {
  return `${window.location.host}${window.location.pathname.replace(/\/$/, '')}`;
}

/** The follow token of the talk the presenter has invited the room to follow, if there is one, and the talk's demo mode, if it has modes. */
export async function liveTalk(): Promise<{ follow: string | null; mode?: string }> {
  try {
    const response = await fetch('/api/remote/live');
    if (!response.ok) return { follow: null };
    const { follow, mode } = (await response.json()) as { follow?: unknown; mode?: unknown };
    return { follow: typeof follow === 'string' ? follow : null, ...(typeof mode === 'string' ? { mode } : {}) };
  } catch {
    return { follow: null };
  }
}

/** True when this page was opened by an address no other device can use. */
export function onlyLocal(): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}

function parse<T>(event: Event): T | null {
  try {
    return JSON.parse((event as MessageEvent<string>).data) as T;
  } catch {
    return null;
  }
}

export interface Handlers {
  onConnected?: (connected: boolean) => void;
  onPosition?: (position: RemotePosition) => void;
  onCommand?: (command: RemoteCommand) => void;
  onPresence?: (presence: Presence) => void;
  /** A follower is sent what a live demo looks like on stage. */
  onDemo?: (demo: { scene: string; html: string }) => void;
  /** The stage is told the token its audience can follow on. */
  onFollow?: (follow: string) => void;
  /** The stage is told the demo mode as it connects, and whenever it changes. */
  onMode?: (status: DemoModeStatus) => void;
}

/** Note when a report of the stage's video arrived, to work out later how far it has got since. */
function heard(position: RemotePosition): RemotePosition {
  return position.video ? { ...position, video: { ...position.video, heard: performance.now() } } : position;
}

/**
 * Listen on a token until the returned function is called. The browser reconnects a dropped
 * stream by itself; a refused one (no stage has opened this token yet) is retried here.
 */
export function listen(token: string, role: Role, handlers: Handlers): () => void {
  let source: EventSource | undefined;
  let retry: number | undefined;
  let stopped = false;

  const open = () => {
    // A stage opened with ?solo (the audit scripts') says so, and the room is never sent to it.
    const solo = role === 'stage' && new URLSearchParams(window.location.search).has('solo');
    source = new EventSource(`/api/remote/${token}/events?role=${role}${solo ? '&solo=1' : ''}`);
    source.addEventListener('open', () => handlers.onConnected?.(true));
    source.addEventListener('position', (event) => {
      const position = parse<RemotePosition>(event);
      if (position) handlers.onPosition?.(heard(position));
    });
    source.addEventListener('command', (event) => {
      const command = parse<RemoteCommand>(event);
      if (command) handlers.onCommand?.(command);
    });
    source.addEventListener('presence', (event) => {
      const presence = parse<Presence>(event);
      if (presence) handlers.onPresence?.(presence);
    });
    source.addEventListener('demo', (event) => {
      const demo = parse<{ scene: string; html: string }>(event);
      if (demo && typeof demo.scene === 'string' && typeof demo.html === 'string') handlers.onDemo?.(demo);
    });
    source.addEventListener('follow', (event) => {
      const follow = parse<{ token: string }>(event);
      if (follow) handlers.onFollow?.(follow.token);
    });
    source.addEventListener('mode', (event) => {
      const status = parse<DemoModeStatus>(event);
      if (status) handlers.onMode?.(status);
    });
    source.addEventListener('error', () => {
      handlers.onConnected?.(false);
      if (stopped || source?.readyState !== EventSource.CLOSED) return;
      retry = window.setTimeout(open, 2000);
    });
  };
  open();

  return () => {
    stopped = true;
    window.clearTimeout(retry);
    source?.close();
  };
}

function post(token: string, what: 'position' | 'command' | 'demo', body: RemotePosition | RemoteCommand | { scene: string; html: string }): void {
  // A lost message is not worth an error on stage: the next one carries the full state anyway.
  void fetch(`/api/remote/${token}/${what}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined);
}

export const sendPosition = (token: string, position: RemotePosition) => post(token, 'position', position);
export const sendDemo = (token: string, scene: string, html: string) => post(token, 'demo', { scene, html });
export const sendCommand = (token: string, command: RemoteCommand) => post(token, 'command', command);
