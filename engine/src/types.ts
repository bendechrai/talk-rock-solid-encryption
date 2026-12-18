import type { ComponentType } from 'react';

/** A GSAP timeline that a step adds its animation to. */
export type Timeline = gsap.core.Timeline;

/**
 * One click of the clicker. `build` describes how the stage changes; the engine plays it when you
 * advance, and can also jump straight to the state before or after it.
 */
export interface Step {
  /** Speaker notes for the state this step leads to. */
  notes?: string;
  build?: (tl: Timeline) => void;
}

export interface Scene {
  /** Used in the URL, so keep it short and stable. */
  id: string;
  title: string;
  /** Speaker notes for the scene's opening state. */
  notes?: string;
  /** Everything that is ever on stage in this scene, including actors that start hidden. */
  View: ComponentType;
  /** The scene opens in its initial state; each step is one advance from there. */
  steps: Step[];
  /**
   * A calm loop that plays over and over while the scene sits at its opening state, such as a
   * title slide while the room fills up. Build it like a step; the engine repeats it. It stops,
   * and the stage goes back to the opening state, the moment the first step plays, so steps
   * never have to know about it. It never runs where the stage has to hold still: with reduced
   * motion (which the audits use) or in the notes window's copies of the slides. End the loop
   * where it started, so the repeat has no jump.
   */
  idle?: (tl: Timeline) => void;
  /**
   * True for a scene that only makes sense with an audience taking part, such as "join on your
   * phone". It is left out while the demos are given from video. See "Demo modes" in the README.
   */
  audienceOnly?: boolean;
  /** For a demo scene: the opening notes to show in place of `notes` while its video plays. */
  recordedNotes?: string;
  /**
   * Buttons for the presenter while this scene is on stage, such as the ones that work its demo. They
   * are shown in the notes window and on a paired phone that may use the demos, never on the stage or
   * to anyone following, and not while the demo plays as a video. The talk's server must still check
   * who is asking.
   */
  Controls?: ComponentType;
}

export interface Position {
  scene: number;
  /** 0 is the scene's opening state; n is the state after the nth step. */
  step: number;
}
