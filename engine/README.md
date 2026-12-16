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
