/**
 * The speaker view's board: the parts of the notes window, each in a box that can be dragged by
 * its title and resized from any edge or corner while the layout is being edited.
 */
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { moved, resized, WIDGETS, type Edges, type Frame, type Layout, type WidgetId } from './layout.ts';
import './speaker.css';

const HANDLES: Edges[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

interface Drag {
  id: WidgetId;
  /** "move", or the edges being pulled. */
  mode: 'move' | Edges;
  startX: number;
  startY: number;
  frame: Frame;
  width: number;
  height: number;
}

export function Board({ layout, editing, children, onFrame, onRaise, maximised }: {
  layout: Layout;
  editing: boolean;
  /** What goes in each box. A part with nothing to show may be left out. */
  children: Partial<Record<WidgetId, ReactNode>>;
  onFrame: (id: WidgetId, frame: Frame) => void;
  onRaise: (id: WidgetId) => void;
  /** The current slide fills the window: its box goes on top of everything. */
  maximised?: boolean;
}) {
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  const start = (id: WidgetId, mode: Drag['mode']) => (event: ReactPointerEvent<HTMLElement>) => {
    if (!editing || event.button !== 0 || !board.current) return;
    event.preventDefault();
    event.stopPropagation();
    const { width, height } = board.current.getBoundingClientRect();
    drag.current = { id, mode, startX: event.clientX, startY: event.clientY, frame: layout.frames[id], width, height };
    event.currentTarget.setPointerCapture(event.pointerId);
    onRaise(id);
  };

  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current) return;
    const dx = ((event.clientX - current.startX) / current.width) * 100;
    const dy = ((event.clientY - current.startY) / current.height) * 100;
    onFrame(current.id, current.mode === 'move' ? moved(current.frame, dx, dy) : resized(current.frame, current.mode, dx, dy));
  };

  const end = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  /** Arrow keys on a focused title move the box; with Shift they resize it. One step is 1 percent. */
  const nudge = (id: WidgetId) => (event: ReactKeyboardEvent<HTMLElement>) => {
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = layout.frames[id];
    onFrame(id, event.shiftKey ? resized(frame, 'se', step[0], step[1]) : moved(frame, step[0], step[1]));
  };

  return (
    <div ref={board} className={editing ? 'speaker-board editing' : 'speaker-board'}>
      {/* Drawn in a fixed order, stacked by z-index: moving a box in the page would drop its drag. */}
      {(Object.keys(WIDGETS) as WidgetId[]).map((id) => {
        const frame = layout.frames[id];
        const index = layout.order.indexOf(id);
        if (frame.hidden || children[id] === undefined) return null;
        const style = {
          left: `${frame.x}%`,
          top: `${frame.y}%`,
          width: `${frame.w}%`,
          height: `${frame.h}%`,
          zIndex: id === 'current' && maximised ? 35 : index + 1,
        };
        return (
          <section key={id} className={`speaker-widget speaker-${id}`} style={style} aria-label={WIDGETS[id]}>
            {children[id]}
            {editing && (
              <div className="speaker-edit">
                <div
                  className="speaker-grip"
                  tabIndex={0}
                  role="button"
                  aria-label={`Move ${WIDGETS[id]}. Arrow keys move it, Shift and arrow keys resize it.`}
                  onPointerDown={start(id, 'move')}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                  onKeyDown={nudge(id)}
                >
                  <span>{WIDGETS[id]}</span>
                  <span className="speaker-size">{Math.round(frame.w)} x {Math.round(frame.h)}</span>
                  <button
                    type="button"
                    className="speaker-hide"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => onFrame(id, { ...frame, hidden: true })}
                  >
                    Hide
                  </button>
                </div>
                {HANDLES.map((edges) => (
                  <div
                    key={edges}
                    className={`speaker-handle speaker-handle-${edges}`}
                    aria-hidden="true"
                    onPointerDown={start(id, edges)}
                    onPointerMove={move}
                    onPointerUp={end}
                    onPointerCancel={end}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
