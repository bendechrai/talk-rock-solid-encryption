import { demoScene } from '../demo/Demo.tsx';
import { endToEnd as endToEndProtocol, ephemeral, plaintext, serverSide } from '../demo/protocols.ts';
import type { Scene } from '../engine/types.ts';
import { deviceScenes } from './devices.tsx';
import { endToEnd } from './endToEnd.tsx';
import { afterDemo4, beforeDemo4 } from './ephemeral.tsx';
import { metadataScenes } from './metadata.tsx';
import { afterDemo3 } from './multiRecipient.tsx';
import { afterDemo2, beforeDemo1, betweenDemo1And2 } from './opening.tsx';
import { rotationScenes } from './rotation.tsx';
import { scalingScenes } from './scaling.tsx';
import { sectionTitle } from './sectionTitle.tsx';
import { keyTrust, takeaways, whoIsEve } from './threats.tsx';

/** Every scene from the talk as it was given at NDC Melbourne, in that order. The cuts below draw on it. */
const melbourne: Scene[] = [
  ...beforeDemo1,
  demoScene(
    'demo-1',
    'Demo 1: a simple chat app',
    plaintext,
    'Send a message each way. Open the server: users, conversations, and the messages in plain text. Change the conversation number in the API tab to read anyone\u2019s chat.',
  ),
  ...betweenDemo1And2,
  demoScene(
    'demo-2',
    'Demo 2: encrypted on the server',
    serverSide,
    'Send messages. The database now holds ciphertext, but the API still answers in plaintext. Decrypt tab: with the one server key, every message opens.',
  ),
  ...afterDemo2,
  sectionTitle(
    'e2e-title',
    'End-to-end encryption: title',
    <>Let&rsquo;s build an <em>end-to-end encrypted</em> chat app</>,
    'So far: plaintext at both ends, encrypted only in the middle. Now encrypt at the ends.',
  ),
  endToEnd,
  demoScene(
    'demo-3',
    'Demo 3: end-to-end encryption',
    endToEndProtocol,
    'Generate a key pair for Alice only, send a message: it is sealed for Alice but not Bob. Generate Bob\u2019s, reply: two copies. Add Charlie to the conversation: no history, but new messages get three copies.',
  ),
  ...afterDemo3,
  ...beforeDemo4,
  demoScene(
    'demo-4',
    'Demo 4: short-lived chat keys',
    ephemeral,
    'Alice generates a chat key and sends; Bob generates his and cannot read that first message. After a minute a key expires: the next send makes a new one. Behind the scenes, Devices: old private keys are still held, until you delete them.',
  ),
  ...afterDemo4,
  ...rotationScenes,
  ...deviceScenes,
  ...scalingScenes,
  ...metadataScenes,
];

// ---------------------------------------------------------------------------------------------
// Cuts of the talk. The scenes above are never edited to fit a slot: a cut is a list of which of
// them to show, in what order, with the notes reworded where the order changes what is being
// said. Both cuts put the concepts before each demo and follow Demo 3 with what is inside a
// sealed copy, which is where they part from Melbourne.
// ---------------------------------------------------------------------------------------------

const byId = new Map(melbourne.map((scene) => [scene.id, scene]));

function pick(id: string): Scene {
  const scene = byId.get(id);
  if (!scene) throw new Error(`No scene called "${id}"`);
  return scene;
}

/** The same scene with some of its notes replaced. Note 0 is the opening; n is the note after click n. */
function retell(id: string, notes: Record<number, string>): Scene {
  const scene = pick(id);
  return {
    ...scene,
    notes: notes[0] ?? scene.notes,
    steps: scene.steps.map((step, index) => (notes[index + 1] === undefined ? step : { ...step, notes: notes[index + 1] })),
  };
}

// ---- Scenes both cuts tell the same way ----

// Straight into why it matters, then a quick introduction, then the content.
const opening = [
  pick('open-title'),
  pick('open-certain'),
  pick('open-why'),
  retell('open-bio', {
    0: 'That is why this matters. Before we get into how: who am I to tell you? Who is this clown? Hi, my name is Ben. Coding since I was 12, breaking software since I was 15. I have loved security and privacy, and the adjacent things like civil liberties, for quite a long time. I have been running tech events, so I appreciate what it takes to put something like this together: thank the crew. And I set my hair on fire at a tech festival when I was 40, so do not trust everything I say. To contact me, I am on LinkedIn or Twitter: bendechrai. Right, into it.',
  }),
  whoIsEve,
];

const plainChat = [
  retell('open-chat-title', {
    0: 'We are going to build a chat app. An input field, save it to a database, display it on another screen. We will build it up piece by piece and see which Eve each step stops.',
  }),
  retell('open-plaintext', {
    0: 'Some icons, because they are fun. Alice and Bob: in a typical encryption story they are always trying to communicate secretly. You have met Eve. Charlie, the third participant, comes later.',
  }),
  pick('demo-1'),
  retell('open-plaintext-eve', {
    0: 'So which Eve does that stop? None of them.',
    2: 'Because the messages are plain text, Eve gets them out: from the database, or by asking the API. Eve plugs a laptop in and there you go: it says "Hi!".',
  }),
];

const onTheServer = [
  pick('open-encrypted-title'),
  pick('open-encrypted'),
  pick('open-encrypted-eve'),
  pick('demo-2'),
  retell('open-recap', {
    1: 'As demonstrated just now: the endpoint\'s job is to decrypt and send out plain text, so Eve only has to ask. What this design did buy: a stolen database or backup is unreadable. What it did not: the server holds the key, and uses it for whoever asks.',
  }),
];

const endToEndAndGroups = [
  pick('e2e-title'),
  endToEnd,
  retell('multi-keys', {
    0: 'Now a third person: Charlie. How does one message reach a group? Alice, Bob and Charlie each have a key pair, made on their own device.',
    1: 'Everyone in the conversation has published their PUBLIC key to the server. The private keys stay where they are.',
  }),
  pick('multi-seal'),
  retell('multi-deliver', {
    4: 'The members each use their own private key to decrypt, and then they can read it. Each private key opens exactly one of the three copies; the others stay shut, by design. Demo three shows exactly this.',
  }),
  pick('demo-3'),
  keyTrust,
];

const symmetric = retell('scale-symmetric', {
  0: 'So inside each sealed copy is symmetric encryption, the kind Demo 2 used. "You just told us that was no good."',
  2: 'The JSON in the demo had an IV and a short ciphertext. That is symmetric encryption, on top of asymmetric.',
  4: 'The cipher is strong: AES is not weaker than public-key maths. The weakness in Demo 2 was that there is one key, and it sat on the server.',
});
const realNumbers = retell('scale-dh-real', {
  0: 'Does one of those numbers need to be a prime? Recap of the toy numbers: 23, the secrets 6 and 5, and the shared 12.',
});
const perPair = retell('scale-pairs', {
  2: 'So a message to the group is still sealed once per reader, each copy under a different key, plus a copy the sender can read back. Diffie-Hellman made each copy small and cheap; it did not make them fewer. Cutting the count down is what sender keys and MLS are for.',
});

const metadataTitle = sectionTitle(
  'meta-title',
  'Metadata attacks: title',
  <><em>Metadata</em> attacks</>,
  'Everything so far protects what a message says. That leaves the Eve who watches the traffic: what leaks without reading a single message.',
);
const thanks = retell('meta-thanks', { 0: 'Thank you for your time. Questions.' });

/**
 * Forty minutes of talk and five of questions. It leaves out multiple devices, device linking,
 * re-encrypting history, the key-by-key ephemeral diagrams and most of scalability.
 */
const short: Scene[] = [
  // 0:00 Who I am, why encrypt, and who Eve is.
  ...opening,
  // 3:00 A plain chat app.
  ...plainChat,
  // 5:00 Encrypted on the server.
  ...onTheServer,
  // 9:00 End-to-end and one sealed copy per recipient, then Demo 3 (13:00, over by 18:00) and who gave you that key.
  ...endToEndAndGroups,
  // 20:00 What is inside a sealed copy.
  retell('scale-symmetric', {
    0: 'One thing I skipped. Those sealed copies were not public-key encryption all the way down: inside each one is symmetric encryption, the kind Demo 2 used. "You just told us that was no good."',
    2: 'The JSON in the demo had an IV and a short ciphertext. That is symmetric encryption, on top of asymmetric.',
    4: 'The cipher is strong: AES is not weaker than public-key maths. The weakness in Demo 2 was that there is one key, and it sat on the server.',
  }),
  pick('scale-dh-title'),
  pick('scale-dh'),
  realNumbers,
  perPair,
  // 24:00 A stolen key, and short-lived keys. Demo 4 at 27:00, over by 31:00.
  pick('multi-chats'),
  pick('eph-title'),
  pick('eph-idea'),
  pick('demo-4'),
  // 31:00 Rotation and retention as one decision.
  retell('rot-rotation', {
    0: 'Key rotation, which you just watched happen. A blue chat for two people, a green chat for three, and each has their keys: the private keys stay on the devices, the server holds the current public keys.',
    3: 'Someone joins the blue chat: Charlie, who now has a blue key pair too. Blue now has three public keys on the server.',
  }),
  pick('rot-message'),
  retell('rot-options', {
    4: 'Or you just forget them, which is so much easier: and the past stays sealed even if the device is compromised. But your users are not going to be happy when the messages disappear. A lost device is the same choice: if the keys only lived there, so did the history. Pros and cons: you have to weigh them up.',
  }),
  // 34:00 Metadata.
  metadataTitle,
  pick('meta-org'),
  pick('meta-protect-title'),
  pick('meta-padding'),
  pick('meta-decoy'),
  pick('meta-fetch'),
  // 38:00 Start this by 38:00 whatever happens.
  takeaways,
  thanks,
];

/**
 * Fifty-four minutes of talk and six of questions: everything in the short cut, plus the
 * key-by-key ephemeral diagrams, re-encrypting history, the retention questions, multiple
 * devices and device linking, how copies multiply, and "beyond chat apps".
 */
const long: Scene[] = [
  // 0:00 Who I am, why encrypt, and who Eve is.
  ...opening,
  // 4:00 A plain chat app.
  ...plainChat,
  // 7:00 Encrypted on the server.
  ...onTheServer,
  // 12:00 End-to-end and one sealed copy per recipient, then Demo 3 (17:00, over by 23:00) and who gave you that key.
  ...endToEndAndGroups,
  // 25:00 What is inside a sealed copy.
  retell('scale-pgp', {
    0: 'One thing I skipped: what is inside a sealed copy. Suppose it were public-key encryption all the way down, the way people picture OpenPGP or GnuPG. Take a message that says "hi", for two people.',
  }),
  symmetric,
  pick('scale-dh-title'),
  pick('scale-dh'),
  pick('scale-dh-use'),
  realNumbers,
  perPair,
  // 29:00 Scale: the copies multiply. Drop this section if Demo 3 ended after 25:00.
  retell('scale-group', { 0: 'Count them. Seven messages between these three people, each one sealed once for each of them.' }),
  retell('scale-payload', {
    1: 'Compare that with the PGP block: one message between two people. The demo is smaller because a curve key is 32 bytes where an RSA-4096 block is 512, and nothing is armoured.',
  }),
  // 31:00 A stolen key, and short-lived keys. Demo 4 at 35:00, over by 39:00.
  pick('multi-chats'),
  ...beforeDemo4,
  pick('demo-4'),
  // 39:00 History, rotation and retention.
  ...afterDemo4,
  ...rotationScenes,
  // 42:00 Multiple devices and linking. One slide of linking if Demo 4 ended after 42:00.
  ...deviceScenes,
  retell('scale-copies', {
    0: 'And devices multiply the copies again. A single message encrypted for three people means three messages. Here are three people and their eight devices.',
  }),
  // 46:00 Metadata.
  metadataTitle,
  pick('meta-org'),
  pick('meta-protect-title'),
  pick('meta-padding'),
  pick('meta-decoy'),
  pick('meta-rotation'),
  pick('meta-fetch'),
  // 51:00 Never drop these.
  pick('meta-beyond'),
  takeaways,
  thanks,
];

export const talks = { '45': short, '60': long } as const;
export type Talk = keyof typeof talks;

/** The talk being given next. The notes window's "Talk length" switches; so does opening the stage as /?talk=60. */
export const DEFAULT_TALK: Talk = '45';

export function isTalk(value: unknown): value is Talk {
  return typeof value === 'string' && value in talks;
}
