/**
 * The actors a scene can put on stage. They live in the talk engine now, shared with every talk;
 * this file keeps the names the scenes already use and adds this talk's own drawings from ./svg.
 * See "Characters, icons and motion" in engine/README.md.
 */
import { addArt } from '@talk/engine';

addArt(import.meta.glob<string>('./svg/*.svg', { query: '?raw', import: 'default', eager: true }));

export {
  Actor, Art, Character, CipherChip, Flow, Group as Frame, Handset, Label, Laptop, Lock, PlainChip, PrivateKey, PublicKey,
  ScreenCipher, ScreenMessage, ScreenNote, Server, type ActorProps,
} from '@talk/engine';
