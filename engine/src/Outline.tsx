/**
 * Outline mode: every scene in the deck at once, as a grid of live thumbnails, with the steps of
 * the picked scene listed beside it. Like reveal.js's overview, for finding your place.
 *
 * Self-contained on purpose: it depends only on the Scene and Position types, GSAP and React, so
 * it can be copied into another deck built on this engine unchanged. See docs/outline-mode.md.
 */
import gsap from 'gsap';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { STAGE } from './stage.ts';
import type { Position, Scene } from './types.ts';
import './outline.css';

/** A run of scenes shown as one group, from `start` to the next section's start. */
export interface OutlineSection {
  title: string;
  /** Id of the section's first scene. A section whose scene is not in this cut is left out. */
  start: string;
  /** Planned length, shown beside the title, with the time the section should start. */
  minutes?: number;
  /** The length when the demos are given from video, if that is different. */
  recordedMinutes?: number;
}

export interface OutlineProps {
  /** The scenes of the cut being given, in order. The outline shows exactly these. */
  scenes: Scene[];
  /** Where the deck is now. The outline opens with it picked and marks it as "now". */
  current: Position;
  /** Go to a place. The outline has already asked to close when this is called. */
  onPick: (position: Position) => void;
  /** Close without moving. */
  onClose: () => void;
  /**
   * True for a scene that runs live (a demo that talks to a server, say). It is drawn as a card
   * marked "Live" instead of a thumbnail, so opening the outline never starts it.
   */
  live?: (scene: Scene) => boolean;
  /** What that card says, in place of "Live". */
  liveLabel?: string;
  /** Groups of scenes, in talk order. Scenes before the first section are shown ungrouped. */
  sections?: OutlineSection[];
  /** Shown in the header, such as which cut of the talk this is. */
  label?: string;
  /** The stage size scenes are drawn for, in stage pixels. */
  stage?: { width: number; height: number };
}

const STAGE_SIZE = STAGE;

/** The first line of a step's notes, short enough for a list. */
function gist(notes: string | undefined): string {
  const text = (notes ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return 'No notes';
  return text.length > 140 ? `${text.slice(0, 137).trimEnd()}…` : text;
}

/**
 * Scenes find their actors with selectors such as '#to-server'. Under the GSAP context below those
 * are looked up inside the thumbnail, except for motion paths: GSAP reads a path given as a string
 * with document.querySelector, which would find the same id on the stage or in another thumbnail.
 * While a thumbnail's timeline first runs, lookups by selector start inside the thumbnail.
 */
function withinScope<T>(scope: HTMLElement, run: () => T): T {
  const original = document.querySelector;
  document.querySelector = function querySelector(this: Document, selectors: string) {
    return scope.querySelector(selectors) ?? original.call(this, selectors);
  } as typeof document.querySelector;
  try {
    return run();
  } finally {
    document.querySelector = original;
  }
}

/** One scene, drawn at a given step and scaled down to `width` CSS pixels. */
function Thumbnail({ scene, step, width, stage }: { scene: Scene; step: number; width: number; stage: { width: number; height: number } }) {
  const frame = useRef<HTMLDivElement>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);

  // Build the scene's steps into one paused timeline, as the deck does, and run it to the end
  // once so every tween has read its targets while the lookups are scoped to this thumbnail.
  useLayoutEffect(() => {
    const scope = frame.current;
    if (!scope) return;
    const context = gsap.context(() => {
      const master = gsap.timeline({ paused: true });
      master.addLabel('s0', 0);
      scene.steps.forEach((s, index) => {
        const stepTimeline = gsap.timeline();
        s.build?.(stepTimeline);
        if (stepTimeline.duration() === 0) stepTimeline.to({}, { duration: 0.01 });
        master.add(stepTimeline);
        master.addLabel(`s${index + 1}`, master.duration());
      });
      withinScope(scope, () => master.seek(master.duration(), false));
      timeline.current = master;
    }, scope);
    return () => {
      timeline.current = null;
      context.revert();
    };
  }, [scene]);

  useLayoutEffect(() => {
    const scope = frame.current;
    const master = timeline.current;
    if (!scope || !master) return;
    withinScope(scope, () => master.seek(`s${Math.min(step, scene.steps.length)}`, false));
  }, [scene, step]);

  const scale = width / stage.width;
  return (
    <div className="outline-thumb-box" style={{ width, height: stage.height * scale }}>
      <div ref={frame} className="outline-thumb-frame" inert style={{ width: stage.width, height: stage.height, transform: `scale(${scale})` }}>
        <div className="scene">
          <scene.View />
        </div>
      </div>
    </div>
  );
}

/** Draws its children only once it has been scrolled near, so a long deck opens quickly. */
function WhenNear({ root, children, placeholder }: { root: HTMLElement | null; children: ReactNode; placeholder: ReactNode }) {
  const marker = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = marker.current;
    if (!element || near) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true);
    }, { root, rootMargin: '400px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [root, near]);
  return <div ref={marker}>{near ? children : placeholder}</div>;
}

const THUMB_WIDTH = 320;

/** Minutes into the talk as m:ss, so a section that starts at 53.5 minutes reads 53:30. */
function clock(minutes: number): string {
  const seconds = Math.round(minutes * 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function Outline({ scenes, current, onPick, onClose, live = () => false, liveLabel = 'Live', sections = [], label, stage = STAGE_SIZE }: OutlineProps) {
  const [picked, setPicked] = useState<Position>(current);
  const grid = useRef<HTMLDivElement>(null);
  const [gridElement, setGridElement] = useState<HTMLDivElement | null>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const steps = useRef<HTMLOListElement>(null);

  const go = useCallback((position: Position) => {
    onClose();
    onPick(position);
  }, [onClose, onPick]);

  const pickScene = useCallback((scene: number) => {
    const index = Math.min(Math.max(scene, 0), scenes.length - 1);
    setPicked({ scene: index, step: index === current.scene ? current.step : 0 });
  }, [scenes.length, current]);

  // Keep the picked scene in view and focused, so Enter on it goes there and a screen reader
  // follows; and keep the picked step in view.
  useEffect(() => {
    const tile = tiles.current[picked.scene];
    tile?.focus({ preventScroll: true });
    tile?.scrollIntoView({ block: 'nearest' });
  }, [picked.scene]);
  useEffect(() => {
    steps.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
  }, [picked]);

  // The outline has the keyboard while it is open: it listens before the deck does and keeps the
  // keys it uses from reaching the deck.
  useEffect(() => {
    // The tile above or below the picked one: the nearest across in the row above or below, so it
    // works however many columns fit and wherever a section starts a new row.
    const vertical = (direction: 1 | -1): number => {
      const here = tiles.current[picked.scene]?.getBoundingClientRect();
      if (!here) return picked.scene;
      const rows = tiles.current
        .map((tile, index) => ({ index, rect: tile?.getBoundingClientRect() }))
        .filter((t): t is { index: number; rect: DOMRect } => t.rect !== undefined && (direction === 1 ? t.rect.top > here.top + 1 : t.rect.top < here.top - 1));
      if (rows.length === 0) return picked.scene;
      const top = direction === 1 ? Math.min(...rows.map((t) => t.rect.top)) : Math.max(...rows.map((t) => t.rect.top));
      const centre = (rect: DOMRect) => rect.left + rect.width / 2;
      return rows
        .filter((t) => Math.abs(t.rect.top - top) < 1)
        .reduce((best, t) => (Math.abs(centre(t.rect) - centre(here)) < Math.abs(centre(best.rect) - centre(here)) ? t : best)).index;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const { scene, step } = picked;
      let handled = true;
      switch (event.key) {
        case 'ArrowRight': pickScene(scene + 1); break;
        case 'ArrowLeft': pickScene(scene - 1); break;
        case 'ArrowDown': pickScene(vertical(1)); break;
        case 'ArrowUp': pickScene(vertical(-1)); break;
        case 'Home': pickScene(0); break;
        case 'End': pickScene(scenes.length - 1); break;
        // Clickers send Page Down and Page Up: they walk through the picked scene's steps.
        case 'PageDown': setPicked({ scene, step: Math.min(step + 1, scenes[scene].steps.length) }); break;
        case 'PageUp': setPicked({ scene, step: Math.max(step - 1, 0) }); break;
        case 'Enter':
        case ' ':
          // A focused button (the picked tile, a step, Close) is pressed by its own click handler.
          if (event.target instanceof HTMLButtonElement) return;
          go(picked);
          break;
        case 'Escape': case 'o': case 'O': onClose(); break;
        // Fullscreen still works; everything else the deck would do (blank, notes, moving on) waits
        // until the outline closes.
        case 'f': case 'F': return;
        default: handled = event.key.length === 1 || event.key === 'Backspace';
      }
      if (handled) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [picked, pickScene, scenes, go, onClose]);

  const totalSteps = scenes.reduce((sum, scene) => sum + scene.steps.length, 0);
  const scene = scenes[picked.scene];
  const stepNotes = [scene.notes, ...scene.steps.map((s) => s.notes)];

  // Which section starts at each scene, with the planned time it starts at when every section
  // before it has a length.
  const sectionAt = new Map<number, OutlineSection & { from?: number }>();
  let elapsed: number | undefined = 0;
  for (const section of sections) {
    const index = scenes.findIndex((s) => s.id === section.start);
    if (index === -1) continue;
    sectionAt.set(index, { ...section, from: elapsed });
    elapsed = elapsed !== undefined && section.minutes !== undefined ? elapsed + section.minutes : undefined;
  }
  const thumbHeight = (stage.height * THUMB_WIDTH) / stage.width;

  return (
    <div className="outline" role="dialog" aria-modal="true" aria-label="Outline of the talk" data-presenter>
      <header className="outline-header">
        <h2>Outline</h2>
        <span>{label ? `${label} · ` : ''}{scenes.length} scenes · {totalSteps} steps</span>
        <span className="outline-keys">Arrows pick a scene · Page Up/Down a step · Enter goes there · Esc or O closes</span>
        <button type="button" onClick={onClose}>Close</button>
      </header>
      <div className="outline-body">
        <div className="outline-grid" ref={(element) => { grid.current = element; setGridElement(element); }} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${THUMB_WIDTH}px, 1fr))` }}>
          {scenes.map((s, index) => {
            const isPicked = index === picked.scene;
            const isNow = index === current.scene;
            const section = sectionAt.get(index);
            const card = (text: string, className = '') => (
              <div className={`outline-thumb-box outline-thumb-card ${className}`} style={{ width: THUMB_WIDTH, height: thumbHeight }}>{text}</div>
            );
            return (
              <Fragment key={s.id}>
                {section && (
                  <h3 className="outline-section">
                    {section.title}
                    {section.minutes !== undefined && (
                      <span>{section.minutes} min{section.from !== undefined ? ` · from ${clock(section.from)}` : ''}</span>
                    )}
                  </h3>
                )}
                <button
                  type="button"
                  ref={(element) => { tiles.current[index] = element; }}
                  className={`outline-tile${isPicked ? ' picked' : ''}${isNow ? ' now' : ''}`}
                  aria-current={isNow ? 'true' : undefined}
                  // The first click picks a scene and lists its steps; a second goes there.
                  onClick={() => (isPicked ? go(picked) : pickScene(index))}
                >
                  {live(s) ? card(liveLabel, 'outline-live') : (
                    <WhenNear root={gridElement} placeholder={card(s.title)}>
                      <Thumbnail scene={s} step={isPicked ? picked.step : s.steps.length} width={THUMB_WIDTH} stage={stage} />
                    </WhenNear>
                  )}
                  <span className="outline-tile-title">
                    <span className="outline-tile-number">{index + 1}</span>
                    {s.title}
                  </span>
                  <span className="outline-tile-meta">
                    {s.steps.length === 1 ? '1 step' : `${s.steps.length} steps`}
                    {isNow && <em> · now at step {current.step}</em>}
                  </span>
                </button>
              </Fragment>
            );
          })}
        </div>
        <aside className="outline-steps">
          <h3><span className="outline-tile-number">{picked.scene + 1}</span>{scene.title}</h3>
          <ol ref={steps}>
            {stepNotes.map((notes, index) => {
              const isPicked = index === picked.step;
              const isNow = picked.scene === current.scene && index === current.step;
              return (
                <li key={index}>
                  <button
                    type="button"
                    className={`outline-step${isPicked ? ' picked' : ''}${isNow ? ' now' : ''}`}
                    aria-current={isPicked ? 'step' : undefined}
                    onClick={() => (isPicked ? go(picked) : setPicked({ scene: picked.scene, step: index }))}
                  >
                    <span className="outline-step-number">{index === 0 ? 'Open' : index}</span>
                    <span title={notes}>{gist(notes)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </div>
  );
}
