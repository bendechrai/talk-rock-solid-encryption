/**
 * The engine's half of a talk's server: the relay between the stage, the presenter's notes window
 * or phone and the room (`createRemote`), and the record of which browsers are the presenter's
 * (`Devices`). A talk's own server mounts both next to its demo's API.
 */
export { createRemote } from './remote.ts';
export { Devices } from './devices.ts';
