/**
 * What a cut of the talk becomes when its demos are given from video: which scenes are left, what
 * the demo scenes show, how the outline groups them, and where a place in one list is in the other.
 */
import type { ComponentType } from 'react';
import type { OutlineSection } from './Outline.tsx';
import type { Position, Scene } from './types.ts';

export const isDemoScene = (scene: Pick<Scene, 'id'>): boolean => scene.id.startsWith('demo-');

/** Each demo scene's recorded twin, made once, so the stage does not take a redraw for a new scene. */
const twins = new WeakMap<Scene, Scene>();

/**
 * A cut with its audience-only scenes left out and a video in place of each demo. A demo scene keeps
 * its id, its steps and their notes, so switching in the middle of one stays on the same click; its
 * steps no longer move anything, since what they moved is not there.
 */
export function recordedScenes(scenes: Scene[], video: (scene: Scene) => ComponentType): Scene[] {
  return scenes.filter((scene) => !scene.audienceOnly).map((scene) => {
    if (!isDemoScene(scene)) return scene;
    let twin = twins.get(scene);
    if (!twin) {
      twin = { ...scene, notes: scene.recordedNotes ?? scene.notes, View: video(scene), idle: undefined, steps: scene.steps.map(({ notes }) => ({ notes })) };
      twins.set(scene, twin);
    }
    return twin;
  });
}

/**
 * The outline's sections for the scenes that are left. A section whose first scene is gone starts at
 * its next one; a section with none left goes, and its minutes with it. One that is quicker from
 * video can say so with `recordedMinutes`.
 */
export function recordedSections(sections: OutlineSection[] | undefined, whole: Scene[], left: Scene[]): OutlineSection[] | undefined {
  if (!sections) return undefined;
  const kept = new Set(left.map((scene) => scene.id));
  const starts = sections
    .map((section) => ({ section, at: whole.findIndex((scene) => scene.id === section.start) }))
    .filter(({ at }) => at !== -1);
  return starts.flatMap(({ section, at }) => {
    const end = Math.min(whole.length, ...starts.map((other) => other.at).filter((other) => other > at));
    const start = whole.slice(at, end).find((scene) => kept.has(scene.id));
    return start ? [{ ...section, start: start.id, minutes: section.recordedMinutes ?? section.minutes }] : [];
  });
}

/**
 * Where to be in `scenes` for the scene called `id`. If it is not there, the next scene of the
 * `whole` cut that is, or the last one before it when nothing follows. Null for a scene the cut has
 * never had.
 */
export function nearest(scenes: Scene[], whole: Scene[], id: string, step: number): Position | null {
  const here = scenes.findIndex((scene) => scene.id === id);
  if (here !== -1) return { scene: here, step };
  const at = whole.findIndex((scene) => scene.id === id);
  if (at === -1) return null;
  const find = (candidates: Scene[]) => {
    for (const { id: wanted } of candidates) {
      const index = scenes.findIndex((scene) => scene.id === wanted);
      if (index !== -1) return index;
    }
    return -1;
  };
  const after = find(whole.slice(at + 1));
  if (after !== -1) return { scene: after, step: 0 };
  const before = find(whole.slice(0, at).reverse());
  return before === -1 ? null : { scene: before, step: Infinity };
}
