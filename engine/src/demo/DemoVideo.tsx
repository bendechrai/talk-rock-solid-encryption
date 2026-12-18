/**
 * A demo scene given from video. It fills the slide, starts by itself with no sound, and stays on its
 * last frame. It never moves the talk on.
 *
 * The stage's copy is the one that counts: the presenter's buttons work it, and it reports how it is
 * doing. The copies in the notes window and on followers' screens play the same file and keep to that.
 */
import { createContext, useContext, useEffect, useRef, useState, type ComponentType } from 'react';
import type { VideoAction, VideoReport } from '../remote/link.ts';
import type { Scene } from '../types.ts';
import { videoShelf } from './videoShelf.ts';

export type VideoRole =
  /** The presenter's stage. */
  | 'stage'
  /** The current slide in the notes window: goes with the stage. */
  | 'mirror'
  /** The next slide in the notes window: its first frame. */
  | 'preview'
  /** Someone following: goes with the stage. */
  | 'follower'
  /** Someone reading the deck on their own, with the browser's own video buttons. */
  | 'reader';

export interface VideoLink {
  role: VideoRole;
  /** What the stage's copy is doing, for a copy that goes with it. */
  lead?: VideoReport;
  /** The stage's copy hands over the way to work it, and null as it goes. */
  attach?: (act: ((action: VideoAction) => void) | null) => void;
  onReport?: (report: VideoReport) => void;
}

export const VideoContext = createContext<VideoLink>({ role: 'reader' });

/** While it plays, the stage says so again this often, so that someone who joins part-way starts near the right place. */
const REPORT_MS = 5000;

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Put a copy where the stage's is. */
function keepWith(video: HTMLVideoElement, lead: VideoReport): void {
  const length = Number.isFinite(video.duration) ? video.duration : lead.duration;
  const since = lead.state === 'playing' && lead.heard !== undefined ? (performance.now() - lead.heard) / 1000 : 0;
  const at = lead.state === 'ended' ? length : Math.min(lead.time + since, length);
  const running = lead.state === 'playing' && at < length - 0.05;
  // A second out is not worth a jump while it runs; a held picture should be the same one.
  if (Math.abs(video.currentTime - at) > (running ? 1 : 0.1)) video.currentTime = at;
  if (running) void video.play().catch(() => undefined);
  else video.pause();
}

function DemoVideo({ id, title }: { id: string; title: string }) {
  const { role, lead, attach, onReport } = useContext(VideoContext);
  const element = useRef<HTMLVideoElement>(null);
  /** The address is settled once, so a copy arriving in memory does not start the video over. Replaying a broken one asks again. */
  const [source, setSource] = useState(() => videoShelf.source(id));
  const [broken, setBroken] = useState(false);
  const report = useRef(onReport);
  report.current = onReport;

  // The stage's copy: start it, say how it goes, and obey the presenter.
  useEffect(() => {
    if (role !== 'stage') return;
    const video = element.current;
    if (!video) {
      report.current?.({ scene: id, state: 'missing', time: 0, duration: 0 });
      attach?.((action) => {
        if (action === 'pause') return;
        setSource(videoShelf.source(id));
        setBroken(false);
      });
      return () => attach?.(null);
    }
    let reason: VideoReport['reason'];
    const tell = () => {
      const waiting = video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
      const state = video.ended ? 'ended' : waiting ? 'loading' : video.paused ? 'paused' : 'playing';
      report.current?.({ scene: id, state, time: video.currentTime, duration: Number.isFinite(video.duration) ? video.duration : 0, ...(state === 'paused' && reason ? { reason } : {}) });
    };
    const play = () => {
      reason = undefined;
      video.play().then(tell, (error: unknown) => {
        if (!(error instanceof DOMException) || error.name !== 'NotAllowedError') return;
        reason = 'blocked';
        tell();
      });
    };
    attach?.((action) => {
      if (action === 'pause') { video.pause(); return; }
      if (action === 'replay') video.currentTime = 0;
      play();
    });
    video.muted = true;
    // Someone who asked for less motion starts it when they mean to. The audits ask too, and need a still picture.
    if (still()) reason = 'reduced-motion';
    else play();
    const events = ['loadeddata', 'playing', 'pause', 'ended', 'seeked', 'waiting'];
    for (const event of events) video.addEventListener(event, tell);
    const timer = window.setInterval(() => { if (!video.paused) tell(); }, REPORT_MS);
    tell();
    return () => {
      for (const event of events) video.removeEventListener(event, tell);
      window.clearInterval(timer);
      attach?.(null);
      video.pause();
    };
  }, [role, id, broken, source, attach]);

  // A copy that goes with the stage's. A follower who asked for less motion has a button instead.
  const own = role === 'reader' || (role === 'follower' && still());
  useEffect(() => {
    const video = element.current;
    if (!video || !lead || own || (role !== 'mirror' && role !== 'follower')) return;
    const keep = () => keepWith(video, lead);
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) keep();
    else video.addEventListener('loadedmetadata', keep, { once: true });
    return () => video.removeEventListener('loadedmetadata', keep);
  }, [role, lead, own, broken]);

  // A copy looking back on its own, away from the stage, plays through by itself.
  const alone = lead === undefined && (role === 'reader' || role === 'follower');
  useEffect(() => {
    if (alone && !still()) void element.current?.play().catch(() => undefined);
  }, [alone]);

  if (broken || lead?.state === 'missing') return <h1 className="scene-title" data-video="missing">{title}</h1>;
  if (role === 'preview') return <img className="demo-video" src={source.poster} alt={`First frame of the recording: ${title}`} onError={() => setBroken(true)} />;
  return (
    <video
      ref={element}
      className="demo-video"
      src={source.video}
      poster={source.poster}
      muted
      playsInline
      preload="auto"
      controls={own}
      aria-label={`Recording: ${title}`}
      onError={() => setBroken(true)}
    />
  );
}

/** What a demo scene shows in recorded mode. */
export function demoVideo({ id, title }: Scene): ComponentType {
  return () => <DemoVideo id={id} title={title} />;
}
