import type { TalkConfig } from '@talk/engine';
import { DEFAULT_TALK, talks } from './scenes/index.tsx';

/** What the engine needs to know about this talk. Scenes and their cuts live in ./scenes. */
export const talk: TalkConfig = {
  title: 'Building Rock-Solid Encrypted Applications',
  speaker: 'Ben',
  cuts: talks,
  defaultCut: DEFAULT_TALK,
};
