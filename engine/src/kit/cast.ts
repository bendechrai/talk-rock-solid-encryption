/**
 * The recurring cast. Every character owns one colour and one shape, and keeps them in every talk:
 * their keys, devices and messages carry both, so the audience can tell whose a thing is at a
 * glance. Characters are deliberately gender-neutral: no pink/blue pairing, no gendered features,
 * and no gendered pronouns in on-screen text.
 *
 * Bob and Sam share a look: Sam is the same person in a support-desk role. Never put both in one
 * scene.
 */
export type Shape = 'triangle' | 'square' | 'circle' | 'diamond' | 'hexagon';

export interface CastMember {
  name: string;
  /** What this character is for, so a new talk casts the same person in the same kind of part. */
  role: string;
  color: string;
  shape: Shape;
}

export const CAST = {
  alice: { name: 'Alice', role: 'The user you are protecting: sends the message, owns the data.', color: '#FFB627', shape: 'triangle' },
  bob: { name: 'Bob', role: 'The person Alice talks to: receives, replies.', color: '#A78BFA', shape: 'square' },
  charlie: { name: 'Charlie', role: 'The third party: joins a group, makes it plural.', color: '#22C7D6', shape: 'circle' },
  eve: { name: 'Eve', role: 'The attacker or eavesdropper. Always the one who should get nothing.', color: '#FF6B5E', shape: 'diamond' },
  sam: { name: 'Sam', role: 'Staff: the helpdesk or admin, with more access than a user.', color: '#A78BFA', shape: 'square' },
  robot: { name: 'Robot', role: 'An AI agent. A talk may give it a name of its own.', color: '#5AB0FF', shape: 'hexagon' },
} as const satisfies Record<string, CastMember>;

export type Who = keyof typeof CAST;
