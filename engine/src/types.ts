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
}

export interface Position {
  scene: number;
  /** 0 is the scene's opening state; n is the state after the nth step. */
  step: number;
}
