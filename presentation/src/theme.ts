/**
 * Colours and cast definitions. The palette, type scale and cast come from the talk engine, so this
 * talk's people look the same in every talk; this file adds the server ids the demo uses.
 */
import { CAST, palette, TYPE } from '@talk/engine';

export const color = palette;

/**
 * Conversations get their own colours, separate from the cast. Ben calls them "the blue
 * conversation" (a private chat) and "the green conversation" (the group chat).
 */
export const conversation = {
  blue: '#4C9DFF',
  green: '#B5E853',
} as const;

export type Who = 'alice' | 'bob' | 'charlie' | 'eve';
export type Shape = 'triangle' | 'square' | 'circle' | 'diamond';

export interface CastMember {
  /** Matches the user id on the server. */
  id: string;
  name: string;
  color: string;
  shape: Shape;
}

export const cast: Record<Who, CastMember> = {
  alice: { id: '1', ...CAST.alice },
  bob: { id: '2', ...CAST.bob },
  charlie: { id: '3', ...CAST.charlie },
  eve: { id: '4', ...CAST.eve },
};

export const castById: Record<string, CastMember & { who: Who }> = Object.fromEntries(
  (Object.entries(cast) as [Who, CastMember][]).map(([who, member]) => [member.id, { ...member, who }]),
);

/** The stage is authored at this size and scaled to fit whatever screen it is shown on. */
export const STAGE = { width: 1920, height: 1080 } as const;

/**
 * Text sizes in stage pixels. The stage is 1080 pixels tall, and someone at the back of a room
 * sits about six to eight screen-heights away, so anything the audience has to read needs to be
 * at least `min`. `texture` is for ciphertext, which only has to look scrambled.
 * `npm run audit:legibility` checks every step of every scene against these.
 */
export const type = TYPE;
