# Talk engine

The deck, stage, notes window, phone remote, device ownership and audits that
every talk shares. A talk keeps its own scenes, look and demos, and describes
itself in `presentation/src/talk.tsx` (title, speaker, scenes, cuts, sections).

Each talk carries its own copy of this folder, so a talk keeps working on the
engine it was built with. `engine/.engine.json` records where the copy came
from and a fingerprint of its files.

## Commands (run from the talk's root)

- `npm run engine:check` shows which engine version the talk has, and lists
  any files changed locally since it was installed.
- `npm run engine:update -- [<repo url or folder>] [--ref <branch or tag>]`
  replaces `engine/` with a newer copy. It refuses if the talk changed engine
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
