import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cutLabel, isCut, useTalk } from '../config.ts';
import { Deck } from '../Deck.tsx';
import { Outline } from '../Outline.tsx';
import { Board } from '../speaker/Board.tsx';
import { PRESETS, useSpeakerLayout, WIDGETS, type WidgetId } from '../speaker/layout.ts';
import { demoVideo } from '../demo/DemoVideo.tsx';
import { isDemoMode, isRecorded } from '../modes.ts';
import { isDemoScene, recordedScenes, recordedSections } from '../recorded.ts';
import { ModeButtons, SceneControls, VideoControls } from './DemoControls.tsx';
import { listen, newToken, onlyLocal, sendCommand, type Presence, type RemoteCommand, type RemotePosition, type VideoReport } from './link.ts';
import { useLocalStage } from './localLink.ts';
import { QrCode } from './QrCode.tsx';
import { withoutDemos } from '../watchDemo.tsx';
import { useDevice } from './device.ts';
import { Devices } from './Devices.tsx';
import './remote.css';

const TIMER = 'talk:remote-timer';

function storedStart(): number | null {
  try {
    const value = Number(sessionStorage.getItem(TIMER));
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}

function clock(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** A phone left on a lectern should not go dark between clicks. */
function useAwake(): void {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((sentinel) => { lock = sentinel; }, () => undefined);
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}

/** True on a screen with room for the arranged speaker view: a laptop, or a phone on its side. */
function useWide(): boolean {
  const query = '(min-width: 760px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setWide(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return wide;
}

/** Time since the first "Next", so the clock starts with the talk and not with the pairing. */
function useTimer(): { elapsed: number | null; start: () => void; reset: () => void } {
  const [startedAt, setStartedAt] = useState(storedStart);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const set = (value: number | null) => {
    try {
      if (value === null) sessionStorage.removeItem(TIMER);
      else sessionStorage.setItem(TIMER, String(value));
    } catch {
      // Without storage the timer simply restarts if the page is reloaded.
    }
    setStartedAt(value);
  };

  return {
    elapsed: startedAt === null ? null : now - startedAt,
    start: () => { if (startedAt === null) set(Date.now()); },
    reset: () => set(null),
  };
}

/** The presenter's phone, or a notes window on the presenting computer: the note for what is on stage, what comes next, a timer, and two big buttons. */
export function Remote({ token }: { token: string }) {
  const [position, setPosition] = useState<RemotePosition | null>(null);
  // The stage says which cut of the talk it is giving; the notes and the next slide follow it.
  const config = useTalk();
  const talk = isCut(config, position?.talk) ? position.talk : config.defaultCut;
  const whole = config.cuts[talk];
  // And how it is giving the demos. From video, the notes are for the scenes that are left.
  const { demoModes } = config;
  const mode = demoModes && isDemoMode(demoModes, position?.mode) ? position.mode : demoModes?.defaultMode;
  const recorded = isRecorded(demoModes, mode);
  const scenes = useMemo(() => (recorded ? recordedScenes(whole, demoVideo) : whole), [whole, recorded]);
  const sections = useMemo(() => (recorded ? recordedSections(config.sections?.[talk], whole, scenes) : config.sections?.[talk]), [config, talk, whole, scenes, recorded]);
  const [presence, setPresence] = useState<Presence>({ stages: 0, remotes: 0, audience: 0 });
  const [connected, setConnected] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [listing, setListing] = useState(false);
  /** Showing the outline of every scene, to send the stage to any of them. */
  const [outlining, setOutlining] = useState(false);
  const device = useDevice();
  /** Showing the slide itself, filling the window, in place of the notes. */
  const [maximised, setMaximised] = useState(false);
  const restore = useRef<{ width: number; height: number; left: number; top: number } | null>(null);

  // The notes window opens small. Showing the slide takes the whole screen, and gives it back after.
  // Only a window the stage opened may be resized; a phone, or a tab, is left alone.
  const maximise = useCallback((on: boolean) => {
    setMaximised(on);
    if (!window.opener) return;
    try {
      if (on) {
        restore.current = { width: window.outerWidth, height: window.outerHeight, left: window.screenX, top: window.screenY };
        // Where this screen starts, so the window stays on the laptop and does not jump to the
        // projector. Not every browser says; one that does not is resized where it stands.
        const { availLeft, availTop } = window.screen as Screen & { availLeft?: number; availTop?: number };
        if (availLeft !== undefined && availTop !== undefined) window.moveTo(availLeft, availTop);
        window.resizeTo(window.screen.availWidth, window.screen.availHeight);
      } else if (restore.current) {
        window.resizeTo(restore.current.width, restore.current.height);
        window.moveTo(restore.current.left, restore.current.top);
        restore.current = null;
      }
    } catch {
      // A browser that refuses leaves the window as it is; it can be resized by hand.
    }
  }, []);
  const timer = useTimer();
  const { start } = timer;
  const wide = useWide();
  const { preset, layout, choosePreset, setFrame, raise } = useSpeakerLayout();
  /** Rearranging the speaker view's boxes. */
  const [editing, setEditing] = useState(false);
  // Laying the boxes out only makes sense on a screen wide enough to show them.
  const arranging = editing && wide;
  useAwake();

  /** When the stage sent the newest place shown here. With modes, each can arrive twice, by the server and directly. */
  const newest = useRef(-Infinity);
  const hear = useCallback((place: RemotePosition) => {
    if (place.at !== undefined) {
      if (place.at < newest.current) return;
      newest.current = place.at;
    }
    setPosition(place);
  }, []);
  // A talk with demo modes can still be driven from this computer with no server.
  /** The video on stage, for the keys that work it. */
  const playable = useRef<VideoReport | undefined>(undefined);
  const { near, send: sendNear } = useLocalStage(token, demoModes !== undefined, hear);
  const send = useCallback((command: RemoteCommand) => {
    if (!demoModes) { sendCommand(token, command); return; }
    const tagged = { ...command, id: newToken() };
    sendNear(tagged);
    sendCommand(token, tagged);
  }, [token, demoModes, sendNear]);

  useEffect(() => {
    document.title = `Remote: ${config.title}`;
    return listen(token, 'remote', {
      onConnected: (value) => {
        setConnected(value);
        if (!value) setPresence({ stages: 0, remotes: 0, audience: 0 });
      },
      onPosition: hear,
      onPresence: setPresence,
    });
  }, [token, config.title, hear]);

  // Opened as a notes window on the presenting computer, it has the keyboard, and a clicker's
  // presses land here rather than on the stage. Pass them on. While the slide fills the window
  // the keyboard belongs to the demo: only a clicker's own keys still turn the page, and Escape
  // brings the notes back.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (maximised) {
        if (event.key === 'Escape') maximise(false);
        else if (event.key === 'PageDown') send({ action: 'next' });
        else if (event.key === 'PageUp') send({ action: 'previous' });
        else return;
        event.preventDefault();
        return;
      }
      const onButton = event.target instanceof HTMLButtonElement;
      // Typing into the demo on the current slide: only a clicker's own keys turn the page.
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
      if (typing && event.key !== 'PageDown' && event.key !== 'PageUp') return;
      switch (event.key) {
        case 'PageDown': case 'ArrowRight': start(); send({ action: 'next' }); break;
        case 'PageUp': case 'ArrowLeft': case 'Backspace': send({ action: 'previous' }); break;
        case ' ': case 'Enter': if (onButton) return; start(); send({ action: 'next' }); break;
        // While the outline is open it has the keyboard; see engine/Outline.tsx.
        case 'o': case 'O': setOutlining(true); break;
        // As on the stage, for a talk with demo modes.
        case 'v': case 'V': if (!demoModes) return; send({ action: 'toggle-video' }); break;
        case 'p': case 'P': if (!playable.current) return; send({ action: 'video', do: playable.current.state === 'playing' ? 'pause' : 'play' }); break;
        case 'r': case 'R': if (!playable.current) return; send({ action: 'video', do: 'replay' }); break;
        default: return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [send, start, maximised, maximise, demoModes]);

  /** How many clicks come before each scene, and how many the whole talk has. */
  const clicks = useMemo(() => {
    const before: number[] = [];
    let total = 0;
    for (const scene of scenes) {
      before.push(total);
      total += scene.steps.length + 1;
    }
    return { before, total };
  }, [scenes]);

  const live = (connected && presence.stages > 0) || near;
  const index = position ? scenes.findIndex((scene) => scene.id === position.scene) : -1;
  const scene = index === -1 ? undefined : scenes[index];
  const step = position?.step ?? 0;

  const note = scene && (step === 0 ? scene.notes : scene.steps[step - 1]?.notes);
  const following = scene && (step < scene.steps.length
    ? { label: 'Next click', note: scene.steps[step]?.notes, position: { scene: scene.id, step: step + 1 } }
    : index < scenes.length - 1
      ? { label: `Next: ${scenes[index + 1].title}`, note: scenes[index + 1].notes, position: { scene: scenes[index + 1].id, step: 0 } }
      : undefined);
  // The demos are live where the presenter allows them: always in the presenter's own browser,
  // and on a paired phone once it is switched on in "Screens". Only a window the stage opened
  // shares what its demo shows with the stage; a phone's copy is its own.
  const local = window.opener !== null;
  const shown = useMemo(() => (device.demos || recorded ? scenes : withoutDemos(scenes)), [device.demos, recorded, scenes]);
  const isDemo = scene !== undefined && isDemoScene(scene);
  const onVideo = recorded && isDemo;
  const video = position?.video?.scene === scene?.id ? position?.video : undefined;
  playable.current = onVideo ? video : undefined;
  const done = scene ? (clicks.before[index] + step + 1) / clicks.total : 0;

  // The parts of the speaker view. On a laptop they sit on a board the presenter can rearrange;
  // on a phone they are stacked, slide first.
  const currentSlide = (
    <figure className="remote-slide remote-current">
      <Deck scenes={shown} mirror={position} />
    </figure>
  );
  const nextSlide = following && (
    <figure className="remote-slide remote-preview" aria-hidden="true">
      <Deck scenes={shown} mirror={following.position} still />
    </figure>
  );
  const whereAndNote = scene && (
    <>
      <p className="remote-where">
        {scene.title}
        <span>{index + 1}/{scenes.length} - {step}/{scene.steps.length}</span>
      </p>
      {isDemo && !recorded && !scene.Controls && <p className="remote-demo">{local && device.demos ? 'Live demo: maximise the slide to drive it from here.' : 'Live demo: drive it on the laptop.'}</p>}
      <p className="remote-note">{note ?? 'No notes for this step.'}</p>
    </>
  );

  // Always in view on a laptop. A phone has no room for that, so there they scroll with the notes.
  const sceneControls = scene?.Controls && !onVideo && <SceneControls key={scene.id} Controls={scene.Controls} allowed={device.demos} />;

  const status = near && !connected ? 'No server: driving the stage in this browser' : !connected ? 'Connecting' : !live ? 'Waiting for the stage' : `Connected: ${cutLabel(config, talk)}`;

  return (
    <main className={['remote', maximised && 'maximised', arranging && 'editing'].filter(Boolean).join(' ')}>
      <header className="remote-top">
        <span className={live ? 'remote-status live' : 'remote-status'}>{status}</span>
        <button type="button" className="remote-timer" onClick={() => { if (timer.elapsed !== null && window.confirm('Reset the timer?')) timer.reset(); }}>
          {timer.elapsed === null ? '0:00' : clock(timer.elapsed)}
        </button>
      </header>
      <div className="remote-progress" aria-hidden="true"><div style={{ width: `${done * 100}%` }} /></div>
      <div className="remote-tools">
        <button type="button" disabled={!scene} onClick={() => maximise(true)}>Maximise slide</button>
        <button type="button" onClick={() => setOutlining(true)}>Outline (O)</button>
        {wide && (
          <label>
            Layout
            <select value={preset ?? 'custom'} onChange={(event) => choosePreset(event.target.value)}>
              {Object.entries(PRESETS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
              {preset === null && <option value="custom">Your layout</option>}
            </select>
          </label>
        )}
        {wide && (
          <button type="button" className={editing ? 'on' : undefined} aria-pressed={editing} onClick={() => setEditing((value) => !value)}>
            {editing ? 'Done editing' : 'Edit layout'}
          </button>
        )}
        <button type="button" onClick={() => setPairing(true)}>Pair a phone</button>
        {device.owner && <button type="button" onClick={() => setListing(true)}>Screens</button>}
        <button
          type="button"
          className={position?.audienceCode ? 'on' : undefined}
          aria-pressed={position?.audienceCode ?? false}
          disabled={!live}
          onClick={() => send({ action: 'audience-code' })}
        >
          {position?.audienceCode ? 'Hide audience code' : 'Show audience code'}
        </button>
        <label>
          Talk length
          <select value={talk} disabled={!live} onChange={(event) => send({ action: 'talk', talk: event.target.value })}>
            {Object.keys(config.cuts).map((name) => <option key={name} value={name}>{/^\d+$/.test(name) ? `${name} minutes` : name}</option>)}
          </select>
        </label>
        {presence.audience > 0 && <span>{presence.audience} following</span>}
      </div>

      {demoModes && <ModeButtons modes={demoModes} position={position} disabled={!live} onChoose={(name) => send({ action: 'mode', mode: name })} />}

      {arranging && (
        <div className="speaker-editbar">
          <span>Drag a box by its title, or pull an edge or corner.</span>
          {(Object.keys(WIDGETS) as WidgetId[]).filter((id) => layout.frames[id].hidden).map((id) => (
            <button key={id} type="button" onClick={() => setFrame(id, { ...layout.frames[id], hidden: false })}>Show {WIDGETS[id].toLowerCase()}</button>
          ))}
          <button type="button" onClick={() => setEditing(false)}>Done</button>
        </div>
      )}

      {scene ? (
        wide ? (
          <Board layout={layout} editing={arranging} maximised={maximised} onFrame={setFrame} onRaise={raise}>
            {{
              current: currentSlide,
              notes: <div className="remote-notes">{whereAndNote}</div>,
              next: following ? (
                <>
                  <h2>{following.label}</h2>
                  {nextSlide}
                </>
              ) : <h2>End of the talk</h2>,
              upcoming: following ? (
                <>
                  <h2>{following.label}</h2>
                  <p>{following.note ?? 'No notes.'}</p>
                </>
              ) : <h2>End of the talk</h2>,
            }}
          </Board>
        ) : (
          <div className="remote-view">
            {currentSlide}
            {sceneControls}
            <section className="remote-notes">{whereAndNote}</section>
            {following && (
              <section className="remote-following">
                {nextSlide}
                <div>
                  <h2>{following.label}</h2>
                  <p>{following.note ?? 'No notes.'}</p>
                </div>
              </section>
            )}
          </div>
        )
      ) : (
        <div className="remote-view">
          <section className="remote-notes">
            <p className="remote-note">
              {live ? 'Waiting to hear where the talk is.' : 'Open the talk on the presenting computer and press S for the notes window. If the stage was opened afresh, pair this phone again from there.'}
            </p>
          </section>
        </div>
      )}

      {maximised && (
        <button type="button" className="remote-restore" onClick={() => maximise(false)}>Notes (Esc)</button>
      )}

      {wide && sceneControls}
      {onVideo && <VideoControls video={video} disabled={!live} onAct={(action) => send({ action: 'video', do: action })} />}

      <footer className="remote-buttons">
        <button type="button" className="remote-back" disabled={!live} onClick={() => send({ action: 'previous' })}>
          Back
        </button>
        <button type="button" className="remote-next" disabled={!live} onClick={() => { timer.start(); send({ action: 'next' }); }}>
          Next
        </button>
      </footer>

      {outlining && (
        <Outline
          scenes={shown}
          current={{ scene: Math.max(index, 0), step: index === -1 ? 0 : step }}
          // The stage is sent there; this window follows when the stage says where it is.
          onPick={(place) => { if (live) send({ action: 'goto', scene: shown[place.scene].id, step: place.step }); }}
          onClose={() => setOutlining(false)}
          live={isDemoScene}
          liveLabel={recorded ? 'Video' : undefined}
          sections={sections}
          label={`${cutLabel(config, talk)}${recorded && demoModes && mode ? ` · ${demoModes.modes[mode].label}` : ''}`}
        />
      )}
      {listing && <Devices onClose={() => setListing(false)} />}
      {pairing && (
        <aside className="remote-pairing">
          <QrCode text={window.location.href} />
          <p>Scan this with your phone for the same notes, timer and buttons.</p>
          {onlyLocal() && <p className="warning">This address only works on this computer. Open the talk by a name or address your phone can reach.</p>}
          <p className="warning">Anyone who scans this can drive the slides. Keep this window off the projector.</p>
          <button type="button" onClick={() => setPairing(false)}>Close</button>
        </aside>
      )}
    </main>
  );
}
