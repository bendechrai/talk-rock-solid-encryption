/**
 * Where each part of the speaker view sits in the notes window. Every part is a box on a board
 * that fills the space between the toolbar and the buttons, given in percent of that board, so a
 * layout fits any window. The presenter can drag and resize the boxes; the result is kept in this
 * browser's local storage and comes back the next time the notes window opens, in any talk served
 * from the same address.
 */
import { useCallback, useEffect, useState } from 'react';

export type WidgetId = 'current' | 'notes' | 'next' | 'upcoming';

export const WIDGETS: Record<WidgetId, string> = {
  current: 'Current slide',
  notes: 'Notes',
  next: 'Next slide',
  upcoming: 'Next note',
};

/** A box on the board, in percent of the board's width (x, w) and height (y, h). */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
  hidden?: boolean;
}

export interface Layout {
  frames: Record<WidgetId, Frame>;
  /** Back to front: the last one is drawn on top where boxes overlap. */
  order: WidgetId[];
}

export interface Preset extends Layout {
  name: string;
}

/** The smallest a box may be made, in percent of the board. */
export const MIN_SIZE = 8;
/** Boxes snap to this many percent while they are dragged or resized. */
export const SNAP = 1;

export const PRESETS: Record<string, Preset> = {
  'notes-right': {
    name: 'Notes on the right',
    frames: {
      current: { x: 0, y: 0, w: 62, h: 70 },
      next: { x: 0, y: 71, w: 26, h: 29 },
      upcoming: { x: 27, y: 71, w: 35, h: 29 },
      notes: { x: 63, y: 0, w: 37, h: 100 },
    },
    order: ['current', 'next', 'upcoming', 'notes'],
  },
  classic: {
    name: 'Notes under the slide',
    frames: {
      current: { x: 0, y: 0, w: 55, h: 56 },
      notes: { x: 0, y: 57, w: 55, h: 43 },
      next: { x: 56, y: 0, w: 44, h: 45 },
      upcoming: { x: 56, y: 46, w: 44, h: 54 },
    },
    order: ['current', 'notes', 'next', 'upcoming'],
  },
  'notes-only': {
    name: 'Notes only',
    frames: {
      current: { x: 0, y: 0, w: 30, h: 30, hidden: true },
      notes: { x: 0, y: 0, w: 70, h: 100 },
      next: { x: 71, y: 0, w: 29, h: 35 },
      upcoming: { x: 71, y: 36, w: 29, h: 64 },
    },
    order: ['current', 'notes', 'next', 'upcoming'],
  },
};

export const DEFAULT_PRESET = 'notes-right';

const KEY = 'talk:speaker-layout';

interface Saved {
  /** The preset in use, or null once the boxes have been moved by hand. */
  preset: string | null;
  layout: Layout;
}

const ids = Object.keys(WIDGETS) as WidgetId[];

function copy(layout: Layout): Layout {
  return {
    frames: Object.fromEntries(ids.map((id) => [id, { ...layout.frames[id] }])) as Record<WidgetId, Frame>,
    order: [...layout.order],
  };
}

function clampFrame(frame: Frame): Frame {
  const w = Math.min(100, Math.max(MIN_SIZE, frame.w));
  const h = Math.min(100, Math.max(MIN_SIZE, frame.h));
  return { ...frame, w, h, x: Math.min(100 - w, Math.max(0, frame.x)), y: Math.min(100 - h, Math.max(0, frame.y)) };
}

/** A saved layout from an older or newer engine may lack a box, or have one out of range: mend it. */
export function mend(raw: unknown): Saved | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<Saved>;
  const layout = value.layout as Partial<Layout> | undefined;
  const fallback = PRESETS[DEFAULT_PRESET];
  if (!layout || typeof layout.frames !== 'object' || layout.frames === null) return null;
  const frames = {} as Record<WidgetId, Frame>;
  for (const id of ids) {
    const frame = (layout.frames as Record<string, Partial<Frame>>)[id];
    const numbers = frame && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(frame[k as keyof Frame]));
    frames[id] = numbers ? clampFrame({ x: frame.x!, y: frame.y!, w: frame.w!, h: frame.h!, hidden: frame.hidden === true }) : { ...fallback.frames[id] };
  }
  const order = Array.isArray(layout.order) ? layout.order.filter((id): id is WidgetId => ids.includes(id as WidgetId)) : [];
  for (const id of fallback.order) if (!order.includes(id)) order.push(id);
  const preset = typeof value.preset === 'string' && value.preset in PRESETS ? value.preset : null;
  return { preset, layout: { frames, order: [...new Set(order)] } };
}

function load(): Saved {
  try {
    const stored = localStorage.getItem(KEY);
    const saved = stored ? mend(JSON.parse(stored)) : null;
    if (saved) return saved.preset ? { preset: saved.preset, layout: copy(PRESETS[saved.preset]) } : saved;
  } catch {
    // Unreadable or no storage: start from the default.
  }
  return { preset: DEFAULT_PRESET, layout: copy(PRESETS[DEFAULT_PRESET]) };
}

function save(saved: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Without storage the layout lasts until the window is closed.
  }
}

export function snap(value: number): number {
  return Math.round(value / SNAP) * SNAP;
}

/** A box moved by (dx, dy) percent, kept on the board. */
export function moved(frame: Frame, dx: number, dy: number): Frame {
  return clampFrame({ ...frame, x: snap(frame.x + dx), y: snap(frame.y + dy) });
}

/** Which edges a resize handle drags: some of n, s, e and w. */
export type Edges = string;

/** A box with the given edges pulled by (dx, dy) percent, no smaller than MIN_SIZE and kept on the board. */
export function resized(frame: Frame, edges: Edges, dx: number, dy: number): Frame {
  let { x, y, w, h } = frame;
  const right = x + w;
  const bottom = y + h;
  if (edges.includes('e')) w = Math.min(100 - x, Math.max(MIN_SIZE, snap(w + dx)));
  if (edges.includes('s')) h = Math.min(100 - y, Math.max(MIN_SIZE, snap(h + dy)));
  if (edges.includes('w')) {
    x = Math.max(0, Math.min(right - MIN_SIZE, snap(x + dx)));
    w = right - x;
  }
  if (edges.includes('n')) {
    y = Math.max(0, Math.min(bottom - MIN_SIZE, snap(y + dy)));
    h = bottom - y;
  }
  return { ...frame, x, y, w, h };
}

/** The speaker view's layout, kept in local storage, and the ways to change it. */
export function useSpeakerLayout() {
  const [saved, setSaved] = useState<Saved>(load);

  // Another notes window in this browser (say, a second talk) changing the layout changes this one.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== KEY) return;
      setSaved(load());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = useCallback((next: Saved) => {
    save(next);
    setSaved(next);
  }, []);

  const choosePreset = useCallback((preset: string) => {
    if (preset in PRESETS) update({ preset, layout: copy(PRESETS[preset]) });
  }, [update]);

  const setFrame = useCallback((id: WidgetId, frame: Frame) => {
    setSaved((current) => {
      const layout = copy(current.layout);
      layout.frames[id] = frame;
      const next = { preset: null, layout };
      save(next);
      return next;
    });
  }, []);

  const raise = useCallback((id: WidgetId) => {
    setSaved((current) => {
      if (current.layout.order[current.layout.order.length - 1] === id) return current;
      const layout = copy(current.layout);
      layout.order = [...layout.order.filter((other) => other !== id), id];
      const next = { ...current, layout };
      save(next);
      return next;
    });
  }, []);

  return { preset: saved.preset, layout: saved.layout, choosePreset, setFrame, raise };
}
