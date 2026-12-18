/**
 * The talk engine: everything a talk needs that is not the talk itself. A talk imports from here,
 * never from the engine's files directly, so the engine can be updated underneath it.
 *
 *   import { mountTalk, sectionTitle, show, type Scene } from '@talk/engine';
 */
import './base.css';

export { mountTalk } from './mount.tsx';
// Demo modes. A talk's shared code and admin page can have these alone, from '@talk/engine/modes'.
export { CANNED, chooseDemoMode, fetchDemoMode, LIVE, OPEN, RECORDED, type ChooseResult, type DemoMode, type DemoModes, type DemoModeStatus } from './modes.ts';
export { cutLabel, isCut, pickScenes, scenesById, useTalk, type TalkConfig } from './config.ts';

// Scenes and steps.
export type { Position, Scene, Step, Timeline } from './types.ts';
export { STAGE } from './stage.ts';
export { Stage, Svg } from './Stage.tsx';
export * from './motion.ts';
export { sectionTitle } from './sectionTitle.tsx';
export { Deck } from './Deck.tsx';
export { Outline, type OutlineProps, type OutlineSection } from './Outline.tsx';

// The shared cast, drawings and actors. See "Characters, icons and motion" in the README.
import './kit/kit.css';
export { addArt, artNames, asset, type Asset } from './kit/art.ts';
export { CAST, type CastMember, type Shape, type Who } from './kit/cast.ts';
export { palette, TYPE } from './kit/palette.ts';
export {
  Actor, Art, Character, CipherChip, Flow, Group, Handset, Label, Laptop, Lock, PlainChip, PrivateKey, PublicKey,
  ScreenCipher, ScreenMessage, ScreenNote, Server, type ActorProps,
} from './kit/actors.tsx';
export { Icon } from './kit/Icon.tsx';

// Live demos.
export { withoutDemos } from './watchDemo.tsx';
export { Scope, useShared, useSharedScroll } from './demo/shared.ts';
export { usePolling } from './demo/usePolling.ts';
export { keepPasswordManagersOut } from './demo/noAutofill.ts';
export { useDemoPicture } from './remote/demoMirror.ts';
export { QrCode } from './remote/QrCode.tsx';

// The speaker view.
export { DEFAULT_PRESET, PRESETS, WIDGETS, type Frame, type Layout, type Preset, type WidgetId } from './speaker/layout.ts';

export { ENGINE_VERSION } from './version.ts';
