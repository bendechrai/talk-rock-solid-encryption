# Building Rock-Solid Encrypted Applications

The talk and its live demos in one repository. The slides are animated scenes that run in the
browser, and the demos are the real chat app ("Whisper") running against a real backend, on the
same stage.

## Running it

### With Docker (recommended)

All you need is Docker. On a new machine:

```bash
git clone https://github.com/bendechrai/talk-rock-solid-encryption.git
```

```bash
cd talk-rock-solid-encryption && docker compose up -d --build
```

Then open http://localhost:5173. That is the whole talk: one container, one port, serving the
built presentation and the chat backend together. It needs no internet once the image is built.

```bash
docker compose logs -f
```

```bash
docker compose down
```

The demo database lives in a Docker volume and survives restarts. `docker compose down -v`
deletes it; so does "Reset" in a demo.

The port is published on this machine only, because the demo backend has no login (that is part
of the demonstration). `TALK_PORT=8080 docker compose up -d` moves it to another port, and
`TALK_BIND=0.0.0.0` offers it to the local network.

### Working on the talk

The same container with hot reload: edit anything under `presentation/src`, `server/src` or
`shared/src` and the browser updates.

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Run it again with `--build` after changing a `package.json`.

### Sharing it

The service is called `web` and listens on 5173, so with
[devtun](https://www.npmjs.com/package/devtun) set up, from this folder:

```bash
devtun add rock-solid web 5173
```

devtun writes `docker-compose.override.yml`, which Docker Compose picks up by itself; that file
is specific to your machine and is not committed. Share the built talk, not the hot-reload
version: Vite's dev server refuses host names it does not know (set `VITE_ALLOWED_HOSTS` to the
tunnel's host name if you do need it).

Everyone with the address shares one database and can send messages, change chat members and
press Reset. That is fine for letting people play with the demos, and a reason to keep the
tunnel closed while presenting.

### Hosting it for a talk

The talk runs on Railway at https://encryption.talks.ben.sc, as the project
`talk-rock-solid-encryption` with one service, `web`, built from this Dockerfile.

```bash
railway up --service web
```

It is deployed by that command only, never by a push, so the server cannot restart under a
talk. Three things about the service matter:

- One instance. Who is connected and where the stage is live in the server's memory, so a
  second copy would have half the room.
- A volume at `/data`, holding the demo database and the record of which browser is the
  presenter's. `RAILWAY_RUN_UID=0` is set because Railway mounts volumes as root.
- `PORT=5173`, which the domain points at.

Set `TALK_STAGE_KEY` on the service, to a phrase you can type. With it set, nobody becomes the
presenter by opening the stage first, which matters on a public address: something automated
loads a new site within minutes. To present, open the talk, press K and give the key.

### Without Docker

You need Node.js 22 or newer.

```bash
npm install
```

Either build the talk and serve it from the backend alone (set `PORT` to choose the port, which
defaults to 4000):

```bash
npm run build && npm start
```

Or run the two development servers, backend on 4000 and presentation on 5173, then open
http://localhost:5173:

```bash
npm run dev
```

The diagram scenes work without the backend; the demos need it.

## Presenting

| Key | Does |
| --- | --- |
| Right arrow, Space, Enter, Page Down | Next step |
| Left arrow, Backspace, Page Up | Previous step |
| Home / End | First / last step of the talk |
| B or . | Blank the screen |
| F | Full screen |
| S | Open the presenter's notes window |
| O or Esc | Outline: every scene at once, to find your place and jump to it (see below) |
| A | Show the room the code for following along on their own screens |
| K | Give the stage key, to present from this browser |

A clicker sends Page Down and Page Up, which always work. While you are typing in a demo phone,
Space, Enter and the arrow keys belong to the text field and do not move the talk.

On a touch screen with no keyboard, tap the right two thirds of the stage for next and the left
third for back. Taps on a demo's buttons and fields do their own job and do not turn the page.

Pressing next while a step is still animating finishes that step immediately and plays the one
after. Going back never animates. The address bar always holds the current scene and step, so
reloading the page returns to exactly where you were.

### The outline

Press O (or Esc) on the stage, or "Outline" in the notes window, for a grid of every scene in the
cut being given, each drawn as it looks after its last step. Your place is ringed in green. Click
a scene, or move with the arrow keys, to list its steps and notes beside the grid; Page Up and
Page Down (a clicker) walk through those steps and the thumbnail follows. Enter, or a second
click, goes there; Esc or O closes without moving. The live demos are shown as cards, so opening
the outline never starts one. From the notes window, the stage is sent to the place you pick.

The room sees the outline if you open it on the stage, as with reveal.js's overview. Someone
following along never gets it; someone reading the deck after the talk does, with an Outline
button for touch screens. How it is built, and how to reuse it in another deck:
`docs/outline-mode.md`.

### The notes window and the presenter remote

Press S and a second window opens for you alone: the slide that is on stage, its note, the next
slide and its note, a timer, and Next and Back. Put the stage on the projector and keep this
window on the laptop's own screen. Speaker notes are never shown on the stage.

The arrow keys, Space, Enter and a clicker work in the notes window as they do on the stage, so
it does not matter which window has the keyboard. If the browser blocks the new window, the
stage offers a link to open it; allowing pop-ups for the talk avoids that.

"Maximise slide" fills the window with the slide that is on stage (and the laptop's screen,
where the browser allows a window to resize itself). It is there for the demos: you work the
phones and the server view on the laptop's own screen, facing the room, and the stage on the
projector shows the same thing. Which user each phone is, the chat that is open, what you are
typing, the server view's tab and how far it is scrolled all carry across; the mouse pointer
does not. While the slide is maximised, the arrow keys, Space, Enter and clicks do not turn the
page, so nothing you do in a demo can move the talk. A clicker's Page Down and Page Up still
do. Escape, or the faint "Notes" button in the corner, brings the notes back. This sharing is
between windows of one browser on one computer.

Your phone can be the same thing in your hand. "Pair a phone" in the notes window shows a QR
code; scan it and the phone shows the same view and buttons. The code is only ever shown in the
notes window, never on the stage, because anyone who scans it can drive the slides. Once the
phone is paired you can close the notes window and present from the phone alone. Up to six
windows and phones can share one pairing, and all of them follow the stage. On a phone the
demos are replaced by a placeholder: a phone can step past a demo but cannot drive it.

The pairing lasts as long as the stage's browser tab, reloads included. Opening the talk in a
new tab makes a new pairing and cuts off anything on the old one. The timer starts on your
first Next; click it to reset it.

The phone has to reach whatever serves the talk, which is the fragile part at a venue.
Conference Wi-Fi often blocks one device from talking to another, and a tunnel needs internet at
both ends. The dependable arrangement is the laptop joined to the phone's hotspot, the talk
started with `TALK_BIND=0.0.0.0`, opened on the laptop by its address on that network, and a
clicker in your pocket in case.

### Letting the audience follow along

Press A on the stage, or "Show audience code" in the notes window or on the phone, and the stage shows a
large QR code. Whoever scans it gets the talk on their own screen, moving in step with the
stage. The code goes away at your next click, so the natural place for it is the title slide
while people settle, or the last slide. On the title slide it takes the right half of the stage,
in place of the drawing, and the title stays up; on any other slide it covers the slide.

Under the code is the talk's own address to type, for anyone on a laptop or without a camera.
Anyone who opens that address while your stage is open is taken to follow it, whether or not
you have shown the code. With no stage open, a visitor waits on the title slide and can go no
further. When your stage reaches the last slide the deck opens: from then on, a visitor with no
stage to follow can page through all of it. "Slides open to read" in Screens shows this and
turns it off again. The demos open to everyone at the same moment ("Everyone" in Screens).

Stepping back from the last slide, as in a rehearsal, locks the demos and closes the deck again
if it was closed before. The demos also lock when the server restarts, and the next time the
stage key is given: by you with K or the `?stage-key=` link, or by an audit. With
`TALK_STAGE_KEY` set, a restart locks them even if you opened them by hand in Screens.

Someone following can go back over anything you have covered, but not ahead of it. Going back
stops them following, and a "Sync with Ben" button appears in the corner of their screen to
catch up; they also rejoin by themselves if they page forward to where you are.

This code is safe to show. It holds a second token, worked out from the pairing token by a
one-way hash, that can only listen: it cannot move the slides, and the pairing token cannot be
worked back from it. They do not get a demo of their own: every copy of a demo talks to the same server and would
write into the chat on stage, and their device has none of the keys the phones decrypt with.
What they get is what your demo looks like. While a demo is on stage, the stage sends its
markup whenever it changes, at most every 400 ms, and their screen draws it: messages, typing,
the server inspector and where it is scrolled to. Nothing in it responds to them and their
device never reaches the demo's API. An update measured 2 to 10 KB. Until the first one arrives
they see a "Live demo" placeholder. The notes window shows
how many people are following.

### Who can use the demos

Every browser that opens the talk is given a device id, in a cookie, on its first page load.
The first browser to open the stage itself becomes yours, and from then on the demo server
answers only your browsers and the screens you let in. Everyone else gets the "Live demo"
placeholder, and the server refuses their demo requests even if they open the talk's bare
address. By the time a code is on screen for anyone to scan, your laptop has already loaded the
stage, so it is always first.

"Screens" in the notes window lists every connected screen (your stage and notes windows,
paired phones, people following) with a switch for each: off is the placeholder, on is the live
demos. "Everyone" at the top opens the demos to all of them at once, which suits the end of a
talk. A paired phone that is switched on gets its own copy of a demo; only a notes window on the
presenting computer is mirrored to the stage.

Press K on any copy of the talk to be asked for the stage key. Giving it makes that browser
yours and the only one, which is how to take the talk back if something else opened the stage
first. The key is `TALK_STAGE_KEY` if the server was started with one; then opening the stage
first counts for nothing, the demos are locked from the start, and K is the only way in. Five
wrong keys in a minute and the rest are turned away.

Without `TALK_STAGE_KEY`, until a stage has been opened nothing is locked, so a fresh checkout works as before. The
record of which browser is yours is kept beside the database (`stage.json` in the data volume)
and survives a restart; `docker compose down -v` forgets it along with the demo data. The same
file holds a stage key. (The easier way to add a second laptop is "Make presenter" beside it in
Screens, once it is open and following.) Opening the talk as `/?stage-key=<key>` makes that browser yours as
well, which is how to move to another laptop, and how the audit scripts get in: they read the
key from the running container, or from `TALK_STAGE_KEY`.

## Layout

```
shared/        Types and the encryption code used by both sides (AES-GCM, X25519 sealed boxes)
server/        The Whisper backend: an HTTP API over one JSON file
presentation/  The stage: scenes, artwork, animation engine and the demo chat app
Dockerfile, docker-compose*.yml   The talk as one container; see "Running it"
docs/          Reference material, including a transcript of the talk
```

### The server

The message endpoints come in three versions, one per stage of the talk:

- `/api/v1` stores and returns plaintext.
- `/api/v2` encrypts at rest with a single server key, and decrypts for anyone who asks.
- `/api/v3` stores and returns whatever the client sent, which with end-to-end encryption is
  ciphertext the server cannot read.

None of the endpoints check who is asking. That is part of the demonstration.

`/api/remote` is separate from the chat app: it relays the slide position and next/back between
the stage and a paired phone (`server/src/remote.ts`), over Server-Sent Events, and does need
the pairing token.

Outside Docker the database is `server/data/db.json` (`WHISPER_DB` moves it). It is created on
first run and is not committed. "Reset" in
a demo's header empties it and clears the keys held in the browser.

### The presentation

- `src/art/svg/` holds every drawing as a standalone SVG file. Edit them in any vector tool.
- `src/art/index.tsx` turns drawings into actors: characters, laptops, keys, messages, routes.
- `src/engine/` is the stage. `Deck.tsx` handles navigation; `motion.ts` is the vocabulary scenes
  use to move things (`show`, `pop`, `fly` along a Bézier curve, `along` a route, and so on).
- `src/scenes/` holds the talk. `index.tsx` lists the scenes in order.
- `src/remote/` is the presenter's side: the notes window and phone page, which is this same app
  opened with `?remote=<token>`, and the code the room scans to follow along (`?follow=<token>`).
- `src/demo/` is the chat app. `protocols.ts` defines what a phone does to a message at each
  stage; the phone and the server inspector are shared by every demo.

A scene is a component that puts every actor on stage, plus a list of steps. Each step describes
one click's worth of change:

```tsx
{
  notes: 'Alice encrypts with Bob\'s public key.',
  build: (tl) => {
    fly(tl, '#bob-public-alice', at.bobPublicAtAlice, at.aliceScreen, { bend: -50 });
    swap(tl, '#alice-plain', '#alice-cipher');
  },
}
```

## The talk

There are two cuts, both listed in `presentation/src/scenes/index.tsx`:

| Cut | Size | For |
| --- | --- | --- |
| 45 (the default) | 41 scenes, 138 clicks | A 45-minute slot: 40 minutes of talk, 5 of questions |
| 60 | 63 scenes, 226 clicks | An hour: 54 minutes of talk, 6 of questions |

Choose one with "Talk length" in the notes window, or by opening the stage as `/?talk=60`. The
stage tells the notes window and anyone following which cut it is giving. Switch before you
start: a slide that is not in the other cut sends the stage back to the title. To change which
cut opens by default, change `DEFAULT_TALK`.

A cut is a list of which scenes to show and in what order, with notes reworded where the order
changes what is being said. No scene is edited or removed to make one. Both cuts differ from
the order at NDC Melbourne in the same ways: the attacker is named at the start, the concepts
come before each demo, and Diffie-Hellman comes straight after Demo 3, which already uses it.
The 45-minute cut also leaves out multiple devices, device linking, re-encrypting history, the
key-by-key ephemeral diagrams and most of scalability. The comments in the list carry the time
each section should start. Five Melbourne scenes are in neither cut and are kept in the files
(`multi-third`, `multi-title`, `scale-title`, `scale-symmetric-title`, `meta-summary`).

Each file in `presentation/src/scenes/` is one part of the talk:

| File | Scenes | Covers |
| --- | --- | --- |
| `opening.tsx` | `open-*` | Title, why encryption matters, bio, the plaintext chat app, encryption on the server, recap |
| `endToEnd.tsx` | `e2e` | Key pairs, exchanging public keys through the server, one message end to end |
| `multiRecipient.tsx` | `multi-*` | A third person, one sealed copy per member, what a stolen key exposes |
| `ephemeral.tsx` | `eph-*` | A key pair per conversation, and re-encrypting history for a new member |
| `rotation.tsx` | `rot-*` | Key rotation, and whether to keep old private keys |
| `devices.tsx` | `dev-*` | One user with several devices, and linking a new device |
| `scaling.tsx` | `scale-*` | How copies multiply, symmetric encryption, Diffie-Hellman |
| `metadata.tsx` | `meta-*` | What metadata gives away, ways to hide it, summary |
| `threats.tsx` | `threat-eve`, `trust-keys`, `take-away` | Not in the Melbourne talk: who Eve is, who gave you that key, three takeaways |

Every step carries a presenter note (shown in the notes window) with the narration it serves, taken from the
Melbourne recording (`docs/transcript-ndc-melbourne-2025.md`). Where that narration was
technically inaccurate, the slide shows the accurate version and
`docs/accuracy-review.md` lists what to say instead.

## The demos

Four demo scenes sit in the talk where the live demos happen. Each shows two phones running the
chat app against the real server:

1. **A simple chat app.** Nothing is encrypted.
2. **Encrypted on the server.** The server encrypts at rest with one key and decrypts for anyone.
3. **End-to-end encryption.** Each device has a key pair; a message is sealed once per member.
4. **Short-lived chat keys.** Each conversation gets its own keys, which expire after a minute.

"Behind the scenes" opens the presenter's view of the server next to one phone (pick which with
the two badges beside it):

| Tab | Shows |
| --- | --- |
| Messages | Every stored message: readable text in white, ciphertext in green, sealed messages as one chip per recipient. "Raw" shows the stored value; "Copy" copies it. |
| Chats | Conversations, with members you can add and remove, and the users table. |
| Keys | The public keys the server holds, and each chat key with its time left. |
| API | Ask the API for anything. There is no login. |
| Devices | The keys each device holds. Generate, reveal, copy, delete; for chat keys, expire one now rather than waiting out the minute. |
| Decrypt | Try a key against a stored message. |

"Reset" empties the database and every device's keys; it asks twice.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```

Four audits drive a real browser against the running talk, however it was started. They run on
the host and need Node.js and Playwright:
`npm install && npm install --no-save playwright && npx playwright install chromium`. Set
`PRESENTATION_URL` if the talk is not on http://localhost:5173. They audit the cut the stage
opens with; set `TALK=60` to audit the full talk.

Flag any text too small to read from the back of a room, at every step of every scene:

```bash
npm run audit:legibility -w presentation
```

Replay the four demos following the Melbourne narration and check each beat (this resets the
database):

```bash
npm run audit:demos -w presentation
```

Print every presenter note in click order, and fail if a step has none:

```bash
npm run audit:notes -w presentation
```

Save a screenshot of every step, to review a scene as the audience sees it:

```bash
npm run audit:screenshots -w presentation -- /tmp/shots e2e --play
```

## Licence

MIT.
