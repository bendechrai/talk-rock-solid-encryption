/**
 * The engine's half of a talk's server: the relay between the stage, the presenter's notes window
 * or phone and the room (`createRemote`), and the record of which browsers are the presenter's
 * (`Devices`). A talk's own server mounts both next to its demo's API. A talk with demo modes also has
 * a `DemoModeState`, which it hands to `createRemote` and asks what the audience may do.
 */
export { createRemote } from './remote.ts';
export { Devices } from './devices.ts';
export { DemoModeState, type DemoModeOptions } from './modes.ts';
export { CANNED, LIVE, OPEN, RECORDED, type DemoMode, type DemoModes, type DemoModeStatus } from '../src/modes.ts';
