# Outline mode

A reveal.js-style overview for this deck engine: every scene of the cut being given, as a grid of
live thumbnails, with the picked scene's steps and notes listed beside it. Pick a place and go
there.

It is one self-contained module, `presentation/src/engine/Outline.tsx` with its stylesheet
`presentation/src/engine/outline.css`. It depends only on React, GSAP and the `Scene` and
`Position` types in `engine/types.ts`, so another deck built on this engine can copy both files
unchanged.

## Using it

| Key | In the outline |
| --- | --- |
| Arrow keys | Pick a scene (up and down go to the nearest scene in the row above or below) |
| Page Down / Page Up | Walk through the picked scene's steps; its thumbnail shows that step |
| Home / End | First / last scene |
| Enter or Space | Go to the picked scene and step |
| Esc or O | Close without moving |
| F | Full screen, as on the stage |

A click on a scene picks it and lists its steps; a second click goes there. The same for a step
in the list. Every other key is held back from the deck while the outline is open, so a stray B or
S does not blank the screen or open a window behind it.

What you see:

- Each scene is drawn at the end of its last step, scaled down. The picked scene shows the picked
  step instead. Thumbnails are drawn as they scroll into view, so a long deck opens quickly.
- The current place is ringed in green and its tile says which step the deck is on.
- Scenes marked live (the demos) are cards marked "Live", so opening the outline never mounts a
  demo or calls its server.
- With sections, scenes are grouped under a heading with the planned length and the time the
  section should start (`12 min · from 9:00`).
- The header names the cut and counts scenes and steps.

## Interface

```tsx
import { Outline, type OutlineSection } from './engine/Outline.tsx';

<Outline
  scenes={scenes}                 // Scene[]: the cut being given. The outline shows exactly these.
  current={position}              // Position: where the deck is now; opens with it picked.
  onPick={(place) => moveTo(place)} // Position: go there. onClose has already been called.
  onClose={() => setOpen(false)}  // Close without moving.
  live={(scene) => scene.id.startsWith('demo-')} // optional: drawn as a "Live" card, never mounted.
  sections={sections}             // optional: OutlineSection[] groups, in talk order.
  label="45-minute talk"          // optional: shown in the header.
  stage={{ width: 1920, height: 1080 }} // optional: the stage size scenes are drawn for (default 1920x1080).
/>
```

```ts
interface OutlineSection {
  title: string;
  /** Id of the section's first scene. A section whose scene is not in this cut is left out. */
  start: string;
  /** Planned length in minutes. */
  minutes?: number;
}
```

Sections live beside a cut rather than on each scene, because cuts reorder scenes: a scene can
open a section in one cut and sit in the middle of another. A section runs from its `start` scene
to the next section's. Scenes before the first section are shown ungrouped. The start time shown
for each section adds up the `minutes` of the sections before it, and is left off once one of them
has no length.

Talk cuts need nothing special: pass the scenes of the cut being given, as `Deck` already has
them.

## Dropping it into another deck

1. Copy `engine/Outline.tsx` and `engine/outline.css`.
2. In `Deck.tsx`, add the open state and a key, and render it after the stage:

   ```tsx
   const canOutline = !fixed && (!copy || visitor === 'browsing');
   const [outline, setOutline] = useState(false);
   // in the keydown switch:
   case 'o': case 'O': case 'Escape': if (typing || !canOutline) return; setOutline(true); break;
   // after <Stage>:
   {outline && canOutline && (
     <Outline scenes={scenes} current={position} onPick={(place) => moveTo(place)}
       onClose={() => setOutline(false)} live={(s) => s.id.startsWith('demo-')} />
   )}
   ```

   While it is open the outline listens to the keyboard first (a capture listener on `window`)
   and stops the keys it uses, so the deck's own key handler needs no change beyond opening it.
3. In the notes window, open the same component and send the stage there:
   `onPick={(place) => sendCommand(token, { action: 'goto', scene: scenes[place.scene].id, step: place.step })}`.

Where it is offered in this deck: the presenter's stage, the notes window (also on a paired
phone, where the steps list goes under the grid), and a visitor reading the deck after a talk,
who also gets an "Outline" button for touch screens. Not someone following live, and not the
slide copies inside the notes window.

The stylesheet uses the deck's CSS variables (`--ground`, `--panel`, `--line`, `--text`,
`--muted`, `--cipher`, `--mono`) and falls back to this deck's colours where a page has none.
Thumbnails wrap each View in `<div class="scene">`, as `Deck` does, so a deck's `.scene` and
`.layer` styles apply; animations inside thumbnails are switched off.

## How the thumbnails are drawn

Each thumbnail mounts the scene's `View` at stage size inside a scaled, `inert` frame, compiles
its steps into a paused GSAP timeline the same way `Deck` does (inside a `gsap.context` scoped to
the frame), and seeks to the end. Selectors such as `#alice-plain` then find the thumbnail's own
actors, not the stage's or another thumbnail's.

One exception needed handling. GSAP's MotionPathPlugin reads a path given as a selector string
(`along(tl, '#chip', '#to-server')`) with `document.querySelector`, not through the context, and
several scenes have a `#to-server` with different shapes. While a thumbnail's timeline first runs,
`Outline` points `document.querySelector` at the thumbnail first, then puts it back.

Known limit: SVG references such as `url(#to-server-head)` (a route's arrowhead) resolve to the
first element with that id anywhere in the page, so a thumbnail can borrow an arrowhead from
another scene. In this deck those are the same shape, and a tint difference is the most it shows.
