/**
 * What a talk tells the engine about itself. A talk builds one of these in its own
 * `presentation/src/talk.tsx` and hands it to `mountTalk`.
 */
import { createContext, useContext } from 'react';
import type { OutlineSection } from './Outline.tsx';
import type { DemoModes } from './modes.ts';
import type { Scene } from './types.ts';

export interface TalkConfig {
  /** The talk's title, for the browser tab and the notes window. */
  title: string;
  /** The presenter's name as the room knows it, for "Sync with Ben". */
  speaker: string;
  /**
   * Where the talk is hosted, as people should type it (for example "forget.talks.ben.sc"). It is
   * shown in the bottom-left corner of every slide, so anyone in the room can open the deck.
   * Leave it out to show no address.
   */
  url?: string;
  /**
   * The cuts of the talk: each is a list of scenes, keyed by a short name (usually the slot length
   * in minutes, as in "45" or "60"). A scene whose id starts with `demo-` is a live demo.
   */
  cuts: Record<string, Scene[]>;
  /** The cut the stage opens with when its address does not name one. */
  defaultCut: string;
  /** How the outline groups each cut's scenes. A cut with none is shown as one list. */
  sections?: Record<string, OutlineSection[]>;
  /** What to call a cut in the notes window and the outline. Defaults to "45-minute talk". */
  cutLabel?: (cut: string) => string;
  /**
   * The ways the live demos can be given (from video, live, and so on), for the presenter to switch
   * between. Leave it out and the demos are simply live. See "Demo modes" in the README.
   */
  demoModes?: DemoModes;
}

const TalkContext = createContext<TalkConfig | null>(null);
export const TalkProvider = TalkContext.Provider;

export function useTalk(): TalkConfig {
  const talk = useContext(TalkContext);
  if (!talk) throw new Error('useTalk() needs a <TalkProvider>; mount the talk with mountTalk()');
  return talk;
}

/** "45-minute talk", or whatever the talk calls its cuts. */
export function cutLabel(talk: TalkConfig, cut: string): string {
  return talk.cutLabel ? talk.cutLabel(cut) : /^\d+$/.test(cut) ? `${cut}-minute talk` : cut;
}

export function isCut(talk: TalkConfig, value: string | null | undefined): value is string {
  return value !== null && value !== undefined && Object.hasOwn(talk.cuts, value);
}

/**
 * Every scene the talk has, once each, by id. Cuts may retell a scene with different notes; the
 * first cut that has it wins. New talks pick scenes from old ones through this.
 */
export function scenesById(talk: Pick<TalkConfig, 'cuts' | 'defaultCut'>): Map<string, Scene> {
  const library = new Map<string, Scene>();
  const order = [talk.defaultCut, ...Object.keys(talk.cuts).filter((cut) => cut !== talk.defaultCut)];
  for (const cut of order) for (const scene of talk.cuts[cut] ?? []) if (!library.has(scene.id)) library.set(scene.id, scene);
  return library;
}

/**
 * The scenes named by `ids`, in that order, from a talk's library. A name that is not there stops
 * the talk from loading, with the names that are, so a typo shows at once.
 */
export function pickScenes(talk: Pick<TalkConfig, 'cuts' | 'defaultCut'> & { title?: string }, ids: string[]): Scene[] {
  const library = scenesById(talk);
  const missing = ids.filter((id) => !library.has(id));
  if (missing.length) {
    throw new Error(`${talk.title ?? 'That talk'} has no scene ${missing.join(', ')}. It has: ${[...library.keys()].join(', ')}`);
  }
  return ids.map((id) => library.get(id)!);
}
