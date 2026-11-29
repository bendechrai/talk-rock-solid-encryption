/**
 * Three scenes that are not in the Melbourne talk. They answer what that delivery left open:
 * who the attacker is, why the server still has to be trusted for keys, and what to do with any
 * of this on Monday. The shorter cut of the talk uses them; see `index.tsx`.
 */
import type { ReactNode } from 'react';
import { Character, CipherChip, Flow, Label, Laptop, PlainChip, PrivateKey, PublicKey, ScreenMessage, Server } from '../art/index.tsx';
import { SceneTitle } from '../art/html.tsx';
import { Svg } from '../engine/Stage.tsx';
import { fly, hide, pop, pulse, show } from '../engine/motion.ts';
import type { Scene, Timeline } from '../engine/types.ts';
import { cast, color, type } from '../theme.ts';
import './threats.css';

const EVE = cast.eve.color;

/** Alice, the server and Bob, where the opening scenes put them. */
function Cast({ children }: { children?: ReactNode }) {
  return (
    <>
      <Character who="alice" x={40} y={400} scale={1.5} />
      <Label x={190} y={890} text="Alice" tint={cast.alice.color} />
      <Laptop x={300} y={560} scale={1.5}>
        <ScreenMessage text="Hi!" />
      </Laptop>
      <Server x={800} y={500} scale={1.6} />
      <Laptop x={1260} y={560} scale={1.5}>{children}</Laptop>
      <Character who="bob" x={1580} y={400} scale={1.5} />
      <Label x={1730} y={890} text="Bob" tint={cast.bob.color} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Scene: who is Eve?
// ---------------------------------------------------------------------------------------------

/** A numbered spot on the diagram where Eve can stand, and the words for it in the list. */
function Spot({ n, x, y, text }: { n: number; x: number; y: number; text: string }) {
  return (
    <>
      <g id={`spot-${n}`} opacity="0">
        <circle cx={x} cy={y} r="40" fill={EVE} stroke={color.backdrop} strokeWidth="8" />
        <text x={x} y={y + 17} textAnchor="middle" fontSize="48" fontWeight="700" fill={color.ink}>{n}</text>
      </g>
      <g id={`place-${n}`} opacity="0">
        <circle cx={108} cy={128 + n * 60} r="26" fill={EVE} />
        <text x={108} y={142 + n * 60} textAnchor="middle" fontSize={type.min} fontWeight="700" fill={color.ink}>{n}</text>
        <Label x={156} y={144 + n * 60} text={text} anchor="start" />
      </g>
    </>
  );
}

function spot(n: number, notes: string, extra?: (tl: Timeline) => void) {
  return {
    notes,
    build: (tl: Timeline) => {
      show(tl, `#place-${n}`);
      pop(tl, `#spot-${n}`, '<');
      extra?.(tl);
    },
  };
}

function EveView() {
  return (
    <>
      <Svg>
        <Flow id="eve-wire-in" d="M650 660C710 590 760 590 808 634" tint={color.muted} />
        <Flow id="eve-wire-out" d="M1112 634C1160 590 1210 590 1270 660" tint={color.muted} />
        <Flow id="eve-api" d="M1440 404C1440 500 1280 484 1116 534" tint={EVE} hidden />
        <Cast><ScreenMessage text="Hi!" /></Cast>
        <Character who="eve" x={960} y={70} scale={1.15} />
        <Label x={950} y={260} text="Eve" tint={EVE} anchor="end" />
        <Laptop id="eve-laptop" x={1210} y={150} scale={1.5} />
        <Spot n={1} x={1130} y={800} text="Reads the database" />
        <Spot n={2} x={1300} y={470} text="Calls the API" />
        <Spot n={3} x={730} y={560} text="Watches the traffic" />
        <Spot n={4} x={1440} y={540} text="Takes a device" />
        <Label id="eve-caption" x={960} y={1004} text="Each design that follows stops some of these, never all" tint={color.muted} size={type.min} weight={500} hidden />
      </Svg>
      <SceneTitle>Who is Eve?</SceneTitle>
    </>
  );
}

export const whoIsEve: Scene = {
  id: 'threat-eve',
  title: 'Who is Eve?',
  notes:
    'Before we protect anything: protect it from whom? The attacker in these stories is called Eve, the eavesdropper. Eve is not one person. There are four places Eve can stand, and each one sees something different.',
  View: EveView,
  steps: [
    spot(1, 'One: Eve reads the database. A stolen backup, a leaked dump, an injection bug, someone with access they should not have.'),
    spot(2, 'Two: Eve calls the API, like any other client, and gets whatever the server is willing to hand over.', (tl) => { show(tl, '#eve-api-line', '<'); }),
    spot(3, 'Three: Eve watches the traffic. Not what is stored, but who talks to whom, when, and how much.'),
    spot(4, 'Four: Eve takes a device. Malware, theft, or a border official asking you to unlock it. Keep these four in mind: each design that follows stops some of them, never all.', (tl) => { show(tl, '#eve-caption', '>'); }),
  ],
};

// ---------------------------------------------------------------------------------------------
// Scene: who gave you that key?
// ---------------------------------------------------------------------------------------------

const KEY = 1.8;
const at = {
  /** Bob's public key as the server holds it, and the key Alice's device is given. */
  directory: { x: 870, y: 826 },
  aliceKey: { x: 388, y: 452 },
  eveKey: { x: 1196, y: 250 },
  aliceBubble: { x: 345, y: 640 },
  stored: { x: 825, y: 606 },
  bobScreen: { x: 1305, y: 640 },
  evePlain: { x: 1210, y: 96 },
};

function TrustView() {
  return (
    <>
      <Svg>
        <Flow id="trust-in" d="M650 660C710 590 760 590 808 634" />
        <Flow id="trust-out" d="M1112 634C1160 590 1210 590 1270 660" hidden />
        <Cast />
        <PrivateKey owner="bob" x={1700} y={270} scale={1.6} />
        <PublicKey id="trust-directory" owner="bob" {...at.directory} scale={KEY} />
        <Label id="trust-directory-label" x={960} y={1004} text="the server hands out the public keys" tint={color.muted} size={type.min} weight={500} />

        <PublicKey id="trust-honest" owner="bob" {...at.directory} scale={KEY} hidden />
        <Label id="trust-honest-label" x={478} y={430} text="Bob's key" tint={cast.bob.color} hidden />

        <Character id="trust-eve" who="eve" x={960} y={70} scale={1.15} hidden />
        <Label id="trust-eve-name" x={950} y={260} text="Eve" tint={EVE} anchor="end" hidden />
        <PublicKey id="trust-swapped" owner="eve" {...at.eveKey} scale={KEY} hidden />
        <Label id="trust-swapped-label" x={478} y={430} text="Bob's key?" tint={EVE} hidden />

        <CipherChip id="trust-sealed" text="9fQ2xLm…" {...at.aliceBubble} hidden />
        <PlainChip id="trust-read" text="Hi!" {...at.evePlain} hidden />
        <CipherChip id="trust-resealed" text="t7Kc0Zw…" {...at.stored} hidden />

        <Label id="trust-fix" x={960} y={980} text="Check keys by a route the server does not control" tint={color.cipher} hidden />
        <Label id="trust-fix-how" x={960} y={1042} text="compare safety numbers, scan a code, or sign the keys" tint={color.muted} size={type.min} weight={500} hidden />
      </Svg>
      <SceneTitle>Who gave you that key?</SceneTitle>
    </>
  );
}

export const keyTrust: Scene = {
  id: 'trust-keys',
  title: 'Who gave you that key?',
  notes:
    'One thing that demo skated over. To seal a message for Bob, Alice\'s device asked the server for Bob\'s public key, and believed the answer.',
  View: TrustView,
  steps: [
    {
      notes: 'If the server is honest, Alice gets Bob\'s real key, and everything you just saw holds: only Bob\'s private key opens the copy.',
      build: (tl) => {
        pulse(tl, '#trust-directory');
        fly(tl, '#trust-honest', at.directory, at.aliceKey, { bend: 90, reveal: true, at: '>-0.1' });
        show(tl, '#trust-honest-label', '>-0.1');
      },
    },
    {
      notes: 'But a server that has been broken into, or has been told to, can hand out a different key and say it is Bob\'s. Alice\'s device cannot tell the difference.',
      build: (tl) => {
        pop(tl, '#trust-eve');
        show(tl, '#trust-eve-name', '<0.1');
        pop(tl, '#trust-swapped', '<0.1');
        hide(tl, '#trust-honest, #trust-honest-label', '>0.1');
        fly(tl, '#trust-swapped', at.eveKey, at.aliceKey, { bend: 120, duration: 1.1, at: '<' });
        show(tl, '#trust-swapped-label', '>-0.1');
      },
    },
    {
      notes: 'Alice seals the message for that key. Eve opens it, reads it, seals it again with Bob\'s real key and passes it on. Both ends see a padlock. Neither notices.',
      build: (tl) => {
        fly(tl, '#trust-sealed', at.aliceBubble, at.stored, { bend: -50, reveal: true });
        pop(tl, '#trust-read', '>');
        hide(tl, '#trust-sealed', '>0.2');
        show(tl, '#trust-resealed', '<');
        show(tl, '#trust-out-line', '<');
        fly(tl, '#trust-resealed', at.stored, at.bobScreen, { bend: -50, at: '>-0.1' });
      },
    },
    {
      notes: 'So the keys have to be checked by a route the server does not control. That is what safety numbers and scanned codes are for, and it is the job signing does: it proves whose key this is. End-to-end encryption without it still trusts the server.',
      build: (tl) => {
        hide(tl, '#trust-directory-label');
        show(tl, '#trust-fix', '>');
        show(tl, '#trust-fix-how', '>-0.1');
        pulse(tl, '#trust-swapped-label', '<');
      },
    },
  ],
};

// ---------------------------------------------------------------------------------------------
// Scene: the takeaways
// ---------------------------------------------------------------------------------------------

const TAKE = [
  { top: 232, heading: 'It was never about chat', detail: <>Data in, data out, kept safe in between: <b>records, files, payments</b></> },
  { top: 500, heading: 'Name your Eve first', detail: <>Database, API, traffic or device: <b>each design stops different ones</b></> },
  { top: 768, heading: 'Do not build it yourself', detail: <>Use what has been attacked for years: <b>libsodium, libsignal, MLS</b></> },
];

function TakeawaysView() {
  return (
    <>
      <SceneTitle>Three things to take away</SceneTitle>
      {TAKE.map((take, index) => (
        <section key={take.heading} id={`take-${index}`} className="take-row" style={{ top: take.top, opacity: 0 }}>
          <span className="take-number">{index + 1}</span>
          <div>
            <h2>{take.heading}</h2>
            <p>{take.detail}</p>
          </div>
        </section>
      ))}
    </>
  );
}

function take(index: number, notes: string) {
  return {
    notes,
    build: (tl: Timeline) => {
      tl.fromTo(`#take-${index}`, { opacity: 0, x: -40 }, { opacity: 1, x: 0, duration: 0.45, ease: 'power2.out', immediateRender: false });
    },
  };
}

export const takeaways: Scene = {
  id: 'take-away',
  title: 'Three things to take away',
  notes: 'Three things to take away.',
  View: TakeawaysView,
  steps: [
    take(0, 'One: none of this was about chat. Everything you build is data in, data out, and how it is kept in between. Patient records, shared documents, payment details: the same building blocks.'),
    take(1, 'Two: decide who you are defending against before you choose a design. Someone reading the database, calling the API, watching the traffic or holding a device: each step today stopped some of those and not others.'),
    take(2, 'Three: now that you know how it works, do not build it yourself. libsodium for the primitives, libsignal for messaging, MLS for groups. They have been attacked for years, and yours has not.'),
  ],
};
