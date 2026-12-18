/** The presenter's controls for how the demos are given, in the notes window and on a paired phone. */
import { useEffect, useState, type ComponentType } from 'react';
import { isDemoMode, isRecorded, type DemoModes } from '../modes.ts';
import type { RemotePosition, VideoAction, VideoReport } from './link.ts';

/** One button for each mode, always in view, so that going to video is a single press. A mode with a warning takes a second. */
export function ModeButtons({ modes, position, disabled, onChoose }: { modes: DemoModes; position: RemotePosition | null; disabled: boolean; onChoose: (mode: string) => void }) {
  const [asking, setAsking] = useState<string | null>(null);
  const now = position?.mode;
  const names = Object.keys(modes.modes);
  if (names.length < 2) return null;
  const current = isDemoMode(modes, now) ? modes.modes[now] : undefined;
  const videos = position?.videos;
  const asked = asking === null ? undefined : modes.modes[asking];
  const offersVideo = names.some((name) => isRecorded(modes, name));

  return (
    <section className="remote-modes" aria-label="How the demos are given">
      <div className="remote-modes-row">
        <span className="remote-modes-title">Demos</span>
        <div role="group" aria-label="Demo mode">
          {names.map((name) => (
            <button
              key={name}
              type="button"
              className={name === now ? 'on' : undefined}
              aria-pressed={name === now}
              disabled={disabled}
              onClick={() => {
                const needsAsking = name !== now && modes.modes[name].warning !== undefined;
                setAsking(needsAsking ? name : null);
                if (!needsAsking && name !== now) onChoose(name);
              }}
            >
              {modes.modes[name].label}
            </button>
          ))}
        </div>
        {current?.description && <small className="remote-modes-about">{current.description}</small>}
        {offersVideo && videos && videos.total > 0 && (
          <small>{videos.ready === videos.total ? 'All videos are on the stage.' : `${videos.ready} of ${videos.total} videos are on the stage.`}</small>
        )}
      </div>
      {asking !== null && asked && (
        <div className="remote-modes-ask" role="alertdialog" aria-label={`Change to ${asked.label}?`}>
          <p>{asked.warning}</p>
          <button type="button" onClick={() => setAsking(null)}>Cancel</button>
          <button type="button" className="go" onClick={() => { onChoose(asking); setAsking(null); }}>Change to {asked.label}</button>
        </div>
      )}
      {asking === null && current?.warning && <p className="warning">{current.warning}</p>}
      {position?.modeSaved === false && <p className="warning">The stage has changed, but the server has not been told yet. The stage keeps trying.</p>}
      {videos && videos.missing.length > 0 && <p className="warning">No video for: {videos.missing.join(', ')}.</p>}
    </section>
  );
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** How far the video on stage has got, moving on between the stage's reports. */
function useTime(video: VideoReport | undefined): number {
  const [, tick] = useState(0);
  const playing = video?.state === 'playing';
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(timer);
  }, [playing]);
  if (!video) return 0;
  const since = playing && video.heard !== undefined ? (performance.now() - video.heard) / 1000 : 0;
  return Math.min(video.time + since, video.duration || Infinity);
}

/** Said in words, since the presenter may not be able to see the stage. */
function describe(video: VideoReport | undefined): string {
  if (!video) return 'Waiting for the stage.';
  switch (video.state) {
    case 'loading': return 'Loading the video.';
    case 'playing': return 'Playing.';
    case 'ended': return 'Finished, holding the last frame.';
    case 'paused':
      if (video.reason === 'reduced-motion') return 'Not started: the stage\'s computer asks for reduced motion. Press Play.';
      if (video.reason === 'blocked') return 'The browser would not start it by itself. Press Play, or click the stage once and press P.';
      return 'Paused.';
    case 'missing': return 'No video to show for this demo: it is missing, or this browser cannot play it. The stage shows the title. Talk it through, change to a live mode, or go on.';
  }
}

/** The key that does the same, where there is a keyboard. */
function Key({ name }: { name: string }) {
  return <span className="remote-key" aria-hidden="true"> ({name})</span>;
}

/** Pause, resume and replay for the video on stage. */
export function VideoControls({ video, disabled, onAct }: { video: VideoReport | undefined; disabled: boolean; onAct: (action: VideoAction) => void }) {
  const time = useTime(video);
  const missing = video?.state === 'missing';
  const running = video?.state === 'playing';
  return (
    <section className={missing ? 'remote-video missing' : 'remote-video'} aria-label="The video on stage">
      <span role="status">{describe(video)}</span>
      {video && video.duration > 0 && <span className="remote-video-time">{clock(time)} / {clock(video.duration)}</span>}
      {!missing && video?.state !== 'ended' && (
        <button type="button" disabled={disabled || !video} onClick={() => onAct(running ? 'pause' : 'play')}>{running ? 'Pause' : 'Play'}<Key name="P" /></button>
      )}
      <button type="button" disabled={disabled || !video} onClick={() => onAct('replay')}>{missing ? 'Try again' : 'Replay'}<Key name="R" /></button>
    </section>
  );
}

/** The scene's own buttons, in the same place as the ones for a video. */
export function SceneControls({ Controls, allowed }: { Controls: ComponentType; allowed: boolean }) {
  return (
    <section
      className="remote-controls"
      aria-label="Controls for this slide"
      // A button pressed with the mouse keeps the focus, and the space bar would press it again instead of going on.
      onClick={(event) => { if (event.detail > 0 && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur(); }}
    >
      {allowed ? <Controls /> : <p>This slide has controls. To use them here, allow this device to use the demos, under Screens in the notes window.</p>}
    </section>
  );
}
