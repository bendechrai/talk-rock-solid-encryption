import { mountTalk } from '@talk/engine';
import { talk } from './talk.tsx';
// After the engine's own styles, so this talk's look wins.
import './styles.css';

mountTalk(talk);
