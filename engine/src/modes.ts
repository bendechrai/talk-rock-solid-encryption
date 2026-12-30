/**
 * The ways a talk's live demos can be given: from video, live with prepared input, or wide open.
 * A talk says which it offers with `demoModes` in its config; one that says nothing has no modes and
 * nothing here applies to it.
 *
 * This file is plain data and functions, with no React and no styles, because three places need it:
 * the slides, the talk's server and the talk's own admin page. Import it as `@talk/engine/modes`.
 */

export interface DemoMode {
  /** What the presenter's buttons call it. */
  label: string;
  /**
   * What the stage does with it. `live` runs each demo scene as usual. `recorded` shows each demo
   * scene's video in its place, and leaves out the scenes marked `audienceOnly`.
   */
  demos: 'live' | 'recorded';
  /** A few words on what the audience can do, shown under the buttons. */
  description?: string;
  /** Read out before the mode is chosen, which then takes a second press, and shown for as long as it is on. */
  warning?: string;
}

export interface DemoModes {
  /** Every mode the talk offers, by a short name, in the order the presenter sees them. */
  modes: Record<string, DemoMode>;
  /** The mode a talk starts in until the presenter chooses. */
  defaultMode: string;
}

/** Ready-made modes, so talks word them alike. A talk can change a word (`{ ...CANNED, label: ... }`) or write its own. */
export const RECORDED: DemoMode = { label: 'Recorded', demos: 'recorded', description: 'Each demo plays as a video. Nobody has to take part.' };
export const LIVE: DemoMode = { label: 'Live', demos: 'live', description: 'The demos run for real.' };
export const CANNED: DemoMode = { label: 'Prepared', demos: 'live', description: 'The audience can send the prepared messages, and nothing else.' };
export const OPEN: DemoMode = {
  label: 'Free text',
  demos: 'live',
  description: 'The audience can write anything they like.',
  warning: 'The audience can write anything they like, and it may end up on screen. Do not use this in a session that is streamed or recorded.',
};

const NAME = /^[a-z0-9-]{1,32}$/;

/** Stops a talk with modes that make no sense from loading, saying what is wrong. */
export function checkDemoModes({ modes, defaultMode }: DemoModes): void {
  const names = Object.keys(modes);
  const bad = names.filter((name) => !NAME.test(name));
  if (bad.length) throw new Error(`Demo modes are named with a-z, 0-9 and "-". Not: ${bad.join(', ')}`);
  if (!Object.hasOwn(modes, defaultMode)) throw new Error(`The default demo mode "${defaultMode}" is not one of the talk's: ${names.join(', ')}`);
}

export function isDemoMode({ modes }: DemoModes, name: unknown): name is string {
  return typeof name === 'string' && Object.hasOwn(modes, name);
}

/** Whether a mode shows videos in place of the demos. */
export function isRecorded(config: DemoModes | undefined, name: string | undefined): boolean {
  return config !== undefined && isDemoMode(config, name) && config.modes[name].demos === 'recorded';
}

/** The mode that shows videos, if the talk offers one. */
export function recordedMode({ modes }: DemoModes): string | undefined {
  return Object.keys(modes).find((name) => modes[name].demos === 'recorded');
}

/** The live mode to go to from video when none was in use before: the default, or else the first one with no warning. */
export function liveMode({ modes, defaultMode }: DemoModes): string | undefined {
  if (modes[defaultMode].demos === 'live') return defaultMode;
  return Object.keys(modes).find((name) => modes[name].demos === 'live' && !modes[name].warning);
}

/** The mode as the talk's server has it. */
export interface DemoModeStatus {
  mode: string;
  /** False when nobody has chosen, as far as the server knows, and this is only the default. */
  chosen: boolean;
  /** Names this run of the server, and counts the changes in it, so two answers can be put in order. */
  run: string;
  change: number;
}

export type ChooseResult = { ok: true; status: DemoModeStatus } | { ok: false; refused: boolean; problem: string };

const ADDRESS = '/api/remote/mode';
/** A dead network can leave a request hanging; on stage that must not look like an answer on its way. */
const WAIT_MS = 5000;

/** Ask the server which mode is on. Null when it cannot be asked, or the talk's server has no modes. */
export async function fetchDemoMode(): Promise<DemoModeStatus | null> {
  try {
    const response = await fetch(ADDRESS, { signal: AbortSignal.timeout(WAIT_MS), cache: 'no-store' });
    return response.ok ? ((await response.json()) as DemoModeStatus) : null;
  } catch {
    return null;
  }
}

/**
 * Tell the server to change mode, and with it every open stage and everyone following one. Only one of
 * the presenter's own browsers is obeyed. For a talk's admin page: show the mode's `warning` first.
 */
export async function chooseDemoMode(mode: string): Promise<ChooseResult> {
  try {
    const response = await fetch(ADDRESS, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode }),
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (response.ok) return { ok: true, status: (await response.json()) as DemoModeStatus };
    if (response.status === 403) return { ok: false, refused: true, problem: 'This is not one of the presenter\'s browsers.' };
    return { ok: false, refused: false, problem: `The server did not take it (${response.status}).` };
  } catch {
    return { ok: false, refused: false, problem: 'The server could not be reached.' };
  }
}
