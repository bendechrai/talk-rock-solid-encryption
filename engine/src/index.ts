/**
 * The talk engine: everything a talk needs that is not the talk itself. A talk imports from here,
 * never from the engine's files directly, so the engine can be updated underneath it.
 *
 *   import { mountTalk, sectionTitle, show, type Scene } from '@talk/engine';
 */
import './base.css';

export { mountTalk } from './mount.tsx';
export { cutLabel, isCut, pickScenes, scenesById, useTalk, type TalkConfig } from './config.ts';

// Scenes and steps.
export type { Position, Scene, Step, Timeline } from './types.ts';
export { STAGE } from './stage.ts';
export { Stage, Svg } from './Stage.tsx';
export * from './motion.ts';
export { sectionTitle } from './sectionTitle.tsx';
export { Deck } from './Deck.tsx';
export { Outline, type OutlineProps, type OutlineSection } from './Outline.tsx';

// Live demos.
export { withoutDemos } from './watchDemo.tsx';
export { Scope, useShared, useSharedScroll } from './demo/shared.ts';
export { usePolling } from './demo/usePolling.ts';
export { useDemoPicture } from './remote/demoMirror.ts';
export { QrCode } from './remote/QrCode.tsx';

// The speaker view.
export { DEFAULT_PRESET, PRESETS, WIDGETS, type Frame, type Layout, type Preset, type WidgetId } from './speaker/layout.ts';

export { ENGINE_VERSION } from './version.ts';
