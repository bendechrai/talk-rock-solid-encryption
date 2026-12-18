# Talk engine

The deck, stage, notes window, phone remote, device ownership and audits that
every talk shares. A talk keeps its own scenes, look and demos, and describes
itself in `presentation/src/talk.tsx` (title, speaker, scenes, cuts, sections).

The engine's home is the private repo `bendechrai/talk-engine`. Each talk
carries its own copy in `engine/`, so a talk keeps working on the engine it was
built with, and its Docker build needs no access to the engine repo.
`engine/.engine.json` records where the copy came from and a fingerprint of its
files.

## The talk's address on every slide

Set `url` in a talk's `TalkConfig` (for example `url: 'forget.talks.ben.sc'`) and the engine
shows it in the bottom-left corner of every slide, at 40px, so people in the room can open the
deck themselves. Leave it out and no address is shown. A talk can move or restyle it with
`.talk-url` in its own `styles.css`.

## Characters, icons and motion

The engine has an opinion on how a talk looks when it teaches, not only on how it moves from
slide to slide. Ben's talks explain hard ideas with a small cast, a handful of icons and motion
that means something. Everything here is exported from `@talk/engine`, so every talk tells its
stories with the same people and the same props.

### The cast

| Who | Colour | Shape | Use them for |
| --- | --- | --- | --- |
| `alice` | amber | triangle | the person we're protecting |
| `bob` | violet | square | the person Alice talks to |
| `charlie` | cyan | circle | a third person (group chats, recipients) |
| `eve` | coral | diamond | whoever is watching, stealing or tampering |
| `sam` | violet | square | a teammate or developer (same look as Bob, so never both in one scene) |
| `robot` | sky blue | hexagon | an AI agent |

- One person, one colour and one shape, everywhere: their keys, devices and labels carry the
  same colour and shape, so the room tracks who owns what without reading.
- The cast is gender-neutral: no pink and blue pairing, no gendered features, and no "he" or
  "she" on screen. Names are enough.
- Add a character to `CAST` before a talk invents its own; a talk can extend it
  (`{ ...CAST, server: ... }`) for props that need a colour.
- Draw with `Character`, `Laptop`, `Server`, `Handset`, `PublicKey`, `PrivateKey`, `Lock`,
  `CipherChip`, `PlainChip`, `Group`, `Flow`, `Label` and `Art`. Each is an SVG group placed by
  its top-left corner and animated by its `id`.
- Characters have named parts (`part-arm-l`, `part-eyes`, and so on) so a scene can move one
  arm or blink without redrawing anything.
- A talk adds its own drawings with `addArt(import.meta.glob('./svg/*.svg', { query: '?raw',
  import: 'default', eager: true }))`; a talk drawing with an engine drawing's name replaces it.
- `Icon` puts the same drawings in HTML (a bullet, a table cell, a title).

### Motion

Every movement says something. If you can't say what a move means, cut it.

- **One idea per step.** A step changes one thing the speaker is talking about. Every step has a
  note.
- **`pop` means created, `show` means revealed.** A key being generated pops; a thing that was
  always there fades in.
- **`fly` means it travelled.** A message, key or memory going from one place to another flies,
  with a bend so it reads as a journey. Use `along` when the route itself matters.
- **`pulse` points.** Use it once, on the thing the speaker is saying.
- **`swap` changes what a screen shows.** Draw both states and swap; don't animate text.
- **`dim` pushes into the background**: still there, no longer the point.
- **`shake` refuses**: the wrong key, a blocked request, Eve getting nothing.
- **`blink` keeps a character alive** in a long scene. Sparingly.
- **Copies sit on top of originals.** To show something leaving and staying (a copy, a
  backup), draw a hidden duplicate on the original and fly the duplicate.
- **`idle` loops only before the first step.** A scene can set `idle` to run a calm loop while
  it waits at its opening state, such as the title slide before the talk starts. It stops the
  moment the first step plays, never runs under reduced motion, in the notes window or in audits,
  and must end where it started so the opening state stays true.

### Legibility

On the 1920x1080 stage, text is at least 40px (`TYPE.min`). Texture text that nobody needs to
read (a ciphertext blur, a log in the background) can go to 28px if it's marked
`data-texture`. `palette` and `TYPE` hold the shared colours and sizes.

## Demo modes: a video of each demo, for when nobody is taking part

A talk can offer more than one way to give its live demos, and the presenter can switch between
them before the talk or in the middle of it. A talk that doesn't set `demoModes` has none of this
and works as it always has.

| Mode | Demo scenes | Scenes marked `audienceOnly` |
| --- | --- | --- |
| one with `demos: 'live'` | run for real | shown |
| one with `demos: 'recorded'` | show their video | skipped |

`RECORDED`, `CANNED` (prepared messages only), `OPEN` (free text too, with a warning) and `LIVE` are
ready-made. Use those, change their words, or write your own: the engine only looks at `demos`, and
at `warning`, which is shown before the mode can be chosen and for as long as it is on.

### Adding modes to a talk

1. Say which modes there are, in code that the slides and the server share:

   ```ts
   // shared/src/modes.ts
   import { CANNED, OPEN, RECORDED, type DemoModes } from '@talk/engine/modes';

   export const demoModes: DemoModes = {
     modes: { recorded: RECORDED, canned: CANNED, open: OPEN },
     defaultMode: 'canned',
   };
   // A talk with demos but no audience: { modes: { live: LIVE, recorded: RECORDED }, defaultMode: 'live' }
   ```

2. Give them to the talk, and mark the scenes that need an audience:

   ```tsx
   // presentation/src/talk.tsx
   export const talk: TalkConfig = { /* title, cuts and so on */ demoModes };

   export const joinQr: Scene = { id: 'join-qr', audienceOnly: true, /* ... */ };
   ```

   A demo scene can have `recordedNotes`, shown in place of its `notes` while the video plays. A
   section can have `recordedMinutes`, for the outline, if it is quicker from video.

3. Give them to the server, which is what really decides what the audience may do:

   ```ts
   import { createRemote, DemoModeState } from '@talk/engine/server';

   const enforce = (mode: string) => demo.setFreeText(mode === 'open');
   const modes = new DemoModeState(demoModes, { path: join(dataDir, 'demo-mode.json'), onChange: enforce });
   enforce(modes.mode); // onChange isn't called at startup.
   app.route('/api/remote', createRemote({ modes, isPresenter: (c) => devices.owns(c), /* as before */ }));
   ```

   `modes.mode` and `modes.recorded` can be read at any time. `isPresenter` is needed: without it
   nobody can change the mode. Keep the file with the stage key, on a disk that outlives a restart.
   The slides hide things, but only the server can refuse them.

4. Optionally, let the talk's own admin page change it. Only the presenter's browsers are obeyed:

   ```ts
   import { chooseDemoMode, fetchDemoMode } from '@talk/engine/modes';

   const { label, warning } = demoModes.modes[name];
   if (!warning || window.confirm(`${label}: ${warning}`)) {
     const result = await chooseDemoMode(name);
     if (!result.ok) setError(result.problem);
   }
   ```

### Giving the talk

- **Switch** with the Demos buttons in the notes window or on a paired phone, or press V on either
  the stage or the notes window for video and V again for the live mode you came from.
- **Work the video** with Pause, Play and Replay above Back and Next, or P and R. It starts by itself
  with no sound, stays on its last frame, and never moves the talk on.
- **On a demo**, switching swaps the video in on the same slide and step, and back. Steps keep
  their notes, so a demo scene with three steps still takes three clicks. **On a scene recorded mode
  skips**, the stage goes to the next one that is left, and comes back if you change your mind
  before moving on. Next, Back, the outline, the slide count, section times and links all use the
  scenes that are left.
- **If the server or the network goes away**, V on the stage and the notes window on the same
  computer still work. The stage fetches every video of the cut into memory when it opens, whatever
  the mode, and the notes say when it has them all. It tells the server its mode once it can. A
  paired phone needs the server. Don't reload the stage while the server is away.
- **If a video is missing or won't play**, the stage shows the scene's title, and the notes say so.
- **Followers** see the same video on their own screens, kept in step with the stage and with no
  buttons, as they see a live demo: to watch, not to work. Looking back at one on their own plays it
  from the start. After the talk, visitors reading the deck get the browser's video buttons.
- **Reduced motion:** a stage whose computer asks for it shows the first frame and waits for Play. A
  follower who asks for it gets the browser's video buttons.

The mode is kept until it is changed, including across restarts and from one day to the next, so
look at the Demos buttons before each talk.

### Recording the videos

Add these to the talk's root `package.json`:

```json
"demos:record": "node engine/scripts/record-demos.mjs",
"demos:check": "node engine/scripts/check-demos.mjs"
```

Each demo scene has a script, named after it. Add `recordings` to `include` in
`presentation/tsconfig.json` so it is type-checked.

```ts
// presentation/recordings/demo-round-1.ts
import type { Page } from '@playwright/test';
import type { Recording } from '@talk/engine/recording';

export default {
  // A phone over the stage, so viewers can see where the message comes from. Optional.
  view: { path: '/join', layout: 'over', side: 'right' },
  // Off camera: bring the demo to where the video opens.
  prepare: async ({ post }) => { await post('/api/demo/round', { round: 1, open: true }); },
  run: async ({ stage, view, post, pause, showView }) => {
    await pause(1500);
    await view.getByRole('button', { name: 'The keynote moved' }).tap();
    await pause(3000);
    showView(false); // The phone covers the answers, so take it away.
    await post('/api/demo/probe', { round: 1 });
    await pause(4000);
  },
  data: ['presentation/recordings/answers.json'], // Anything captured that it plays back.
} satisfies Recording<Page>;
```

`layout: 'over'` keeps the stage full size; `'beside'` shrinks it to make room, so 40px text becomes
about 29px. Everything a recording can say is in `src/recording.ts`.

`presentation/recordings/setup.ts` starts a copy of the talk for each scene, so each begins clean. It
exports a `RecordingSetup` whose `start` returns the `url`, the `stageKey` and how to `stop` it. Start
it with the demo's offline models. Without a `setup.ts`, or with `--url`, it records a talk that is
already running, on this computer unless you add `--allow-remote`.

`npm run demos:record` records them all; name some to do only those. Each video is saved as
`presentation/public/demos/<scene id>.mp4` with its first frame beside it as a `.jpg`: 1920x1080, 30
frames a second, H.264 in MP4 (which every current browser plays), with no sound. Slides are mostly
still, so 13 seconds comes to about 1.2 MB. Commit them with the talk.

Recording needs two things on the computer that records, and nothing in the engine or the deployed
talk depends on either:

- **Playwright**, from the talk: `npm install --save-dev @playwright/test`. It uses the Chromium that
  goes with it, then any other already in Playwright's cache. `TALK_BROWSER` names one to use
  instead. It never downloads one.
- **ffmpeg with libx264**: `FFMPEG_PATH`, then `ffmpeg` on the PATH, then the `ffmpeg-static` package
  if the talk has it.

### Checking the videos

`npm run demos:check` fails if a demo scene in any cut has no video, or if one is out of date: the
scene, its script (and what that imports), its `sources` (`presentation/src/demo` unless the script
says otherwise) or its `data` changed since. It needs no browser and takes about a second, so it can
go in the talk's pre-push check. When a change makes no difference to the picture, look at the video
and run `npm run demos:check -- --accept demo-round-1`. That is also how to put in a video made some
other way. `--allow-stale` reports the out-of-date ones without failing.

To run the audits on the recorded version of the talk, set `MODE=recorded`.

## Changing the engine

1. Clone `talk-engine` next to a talk and make the change there.
2. Try it in the talk with `npm run engine:update -- ../talk-engine --force`
   (a local folder is copied as it is), then typecheck, test and look at it.
3. Bump `version` in `package.json`, commit and push `talk-engine`.
4. In each talk, `npm run engine:update` pulls the pushed engine as an ordinary
   change to review and commit. Don't edit a talk's `engine/` directly:
   `engine:check` will list the edits and the next update refuses to overwrite
   them without `--force`.

## Commands (run from the talk's root)

- `npm run engine:check` shows which engine version the talk has, and lists
  any files changed locally since it was installed.
- `npm run engine:update -- [<repo url or folder>] [--ref <branch or tag>]`
  replaces `engine/` with a newer copy, by default from where the current copy
  came from. Fetching from the private repo needs your GitHub access. It refuses if the talk changed engine
  files locally, unless you add `--force`. Review the diff, run
  `npm install`, `npm run typecheck`, `npm test` and `npm run build`, then
  commit it like any other change.
- `node engine/scripts/record-demos.mjs` and `node engine/scripts/check-demos.mjs` record the demos'
  videos and check them; see "Demo modes".
- `npm run talk:new -- <folder> --title "..." [options]` makes a new talk:
  - `--base <talk folder>` starts from that talk (default: this one)
  - `--scenes id,id,...` keeps only those scenes, in that order
  - `--from <talk folder>=id,id,...` borrows scenes, and their demos and
    images, from another talk (repeatable); refer to them in `--scenes` as
    `<name>:id`
  - `--cut <minutes>` makes that the default cut
  - `--list [<talk folder>]` prints a talk's scene ids and titles

Borrowed scenes keep their source code under `presentation/src/from/<name>/`.
A borrowed live demo also needs that talk's server, which isn't copied.

## The notes window

On a laptop the notes window is a board of boxes: current slide, notes, next
slide and next note. Press Edit layout to drag and resize them, hide one, or pick a
preset. The layout is saved in that browser. A phone keeps the stacked view.

A scene can bring its own buttons for the presenter, for example to run its demo:
give it `Controls`, a component. While that scene is on stage they appear just above
Back and Next in the notes window, and above the notes on a paired phone that is
allowed to use the demos. The room never sees them, and they step aside while the
demo plays as a video. The talk's server must check who is asking, as for any demo
request.

## Live demos and password managers

A scene whose id starts with `demo-` is a live demo. Every field in it is marked
`data-1p-ignore`, so 1Password doesn't offer to fill it on the projector, and a
field with no `autocomplete` value of its own gets `autocomplete="off"`. A page
inside a demo's `<iframe>` gets the same treatment when it comes from the talk's
own origin, including `data-1p-ignore` on its `<body>`. A page from another
origin can't be reached from the engine, so it needs `data-1p-ignore` in its own
markup. `keepPasswordManagersOut(element)` does the same for anything else, such
as a window a demo opens.
