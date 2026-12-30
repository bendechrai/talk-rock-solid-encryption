/**
 * What a talk writes to have a demo scene recorded: `presentation/recordings/<scene id>.ts`, with a
 * `Recording` as its default export. `engine/scripts/record-demos.mjs` carries it out. Import these
 * types from `@talk/engine/recording`.
 *
 * `P` is Playwright's `Page`, which the talk imports for itself, so the engine does not need it:
 *
 *   import type { Page } from '@playwright/test';
 *   import type { Recording } from '@talk/engine/recording';
 *
 *   export default { run: async ({ stage, pause }) => { ... } } satisfies Recording<Page>;
 */

/** A second screen in the picture, such as a phone, so viewers can see where the input comes from. */
export interface SecondView {
  /** The page it opens, such as `/join`. It has a browser of its own, so it is a different person from the stage. */
  path: string;
  /** Its size in its own pixels. Default 390 by 844, a phone. */
  width?: number;
  height?: number;
  /** `over` lies on top of the stage, which keeps its full size. `beside` shrinks the stage to make room, and its words with it. Default `over`. */
  layout?: 'over' | 'beside';
  /** Default `right`. */
  side?: 'left' | 'right';
  /** How tall it is in the 1080-pixel-high picture, without its frame. It is drawn at this size, not enlarged. Default 900. */
  shownHeight?: number;
}

export interface RecordingContext<P> {
  /** The stage, sitting at the scene. */
  stage: P;
  /** The second view. Only there when the recording asks for one. */
  view: P;
  /** Where the talk is running, such as `http://localhost:4000`. */
  url: string;
  /** Send something to the talk's server as the presenter, and get its answer. Throws if it is refused. */
  post: (path: string, body?: unknown) => Promise<unknown>;
  /** Another person's page, off camera. */
  open: (path: string) => Promise<P>;
  /** Take the second view out of the picture, to show what it covers, and bring it back. It starts in the picture. */
  showView: (shown: boolean) => void;
  /** Hold still, in milliseconds, so viewers can read. */
  pause: (ms: number) => Promise<void>;
}

export interface Recording<P = unknown> {
  /** Bring the demo to where the video should open. Off camera. */
  prepare?: (context: RecordingContext<P>) => Promise<void>;
  /** What happens in the video. */
  run: (context: RecordingContext<P>) => Promise<void>;
  view?: SecondView;
  /** The demo mode to record in. Default: the talk's own live mode. */
  mode?: string;
  /** The step of the scene to be at. Default 0. */
  step?: number;
  /** How long to stay on the last frame before the end, in milliseconds. Default 1500. */
  hold?: number;
  /** Files and folders that decide what the demo looks like, from the talk's root. Default `presentation/src/demo`. A change in one makes the video out of date. */
  sources?: string[];
  /** Captured data the recording plays back, from the talk's root. A change makes the video out of date. */
  data?: string[];
}

/** `presentation/recordings/setup.ts`: how to start a copy of the talk to record. Each scene gets a fresh one. */
export interface RecordingSetup {
  start: (about: { scene: string }) => Promise<{
    url: string;
    /** The stage key, so that the recorder's browser counts as the presenter's. */
    stageKey?: string;
    stop: () => Promise<void> | void;
  }>;
}
