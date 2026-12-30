/**
 * Plays a list of scenes. One advance (clicker, arrow key, space) plays one step.
 *
 * Each scene's steps are compiled into a single paused GSAP timeline with a label after every
 * step. Advancing plays to the next label; going back, reloading or following a link jumps
 * straight to a label, so the stage is always in an exact, repeatable state.
 */
import gsap from 'gsap';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AudienceCode } from './remote/AudienceCode.tsx';
import { keepPasswordManagersOut } from './demo/noAutofill.ts';
import { showDemo, useDemoBroadcast } from './remote/demoMirror.ts';
import { VideoContext, type VideoLink } from './demo/DemoVideo.tsx';
import { videoOrder, videoShelf } from './demo/videoShelf.ts';
import { isRecorded, recordedMode } from './modes.ts';
import { isDemoScene, nearest } from './recorded.ts';
import { listen, remoteUrl, type RemoteCommand, type RemotePosition, type VideoAction, type VideoReport } from './remote/link.ts';
import type { KeptMode, ModeKeeper } from './remote/modeKeeper.ts';
import { useStageRemote } from './remote/useStageRemote.ts';
import { Outline, type OutlineSection } from './Outline.tsx';
import { Stage } from './Stage.tsx';
import { cutLabel, useTalk } from './config.ts';
import type { Position, Scene } from './types.ts';

gsap.registerPlugin(MotionPathPlugin);

function clamp(scenes: Scene[], position: Position): Position {
  const scene = Math.min(Math.max(position.scene, 0), scenes.length - 1);
  const step = Math.min(Math.max(position.step, 0), scenes[scene].steps.length);
  return { scene, step };
}

/** True when `a` is further into the talk than `b`. */
function after(a: Position, b: Position): boolean {
  return a.scene > b.scene || (a.scene === b.scene && a.step > b.step);
}

/** Where the address says to be. A scene of the `whole` cut that is not being shown leads to the next that is. */
function fromHash(scenes: Scene[], whole: Scene[]): Position {
  const [, id, step] = window.location.hash.split('/');
  const place = nearest(scenes, whole, id, Number(step) || 0);
  return place ? clamp(scenes, place) : { scene: 0, step: 0 };
}

const NOTHING_KEPT = () => () => undefined;

/** The scenes the deck is showing, and where a change of demo mode moved it from, if it had to. */
interface Listing {
  scenes: Scene[];
  /** Changed modes on a scene the new one leaves out: where that was, and the scene it went to instead. */
  moved?: { id: string; step: number; to: string };
}

/** The same place after the list of scenes changes under it, by the scene's id. */
function carry(from: Scene[], to: Scene[], whole: Scene[], position: Position): Position {
  const { id } = from[position.scene];
  const place = nearest(to, whole, id, position.step) ?? nearest(to, from, id, position.step) ?? { scene: 0, step: 0 };
  const next = clamp(to, place);
  return next.scene === position.scene && next.step === position.step ? position : next;
}

/** Reduced motion asks for a still stage. The audits ask for it too, so their pictures repeat. */
function prefersStill(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Keys typed into a demo's text field must not drive the slides. */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** A tap on something that does a job of its own (a demo's buttons and fields) must not also turn the page. */
function isInteractive(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, a, input, textarea, select, summary, label, video[controls], [role="button"]') !== null;
}

/** Space and Enter on a focused button should press the button, not advance. */
function isControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && ['BUTTON', 'A', 'SUMMARY'].includes(target.tagName);
}

/**
 * The talk. With `follow`, it is a copy on an audience member's own screen: it goes wherever the
 * stage goes, and has none of the presenter's tools. With `mirror`, it is the copy inside the
 * presenter's notes window: it shows the place it is given and never moves by itself, so every key
 * and click belongs to whatever is on the slide.
 */
export function Deck({ scenes, sections, talk, onTalk, live = false, visitor, follow, mirror, still = false, keeper, whole = scenes }: {
  scenes: Scene[]; follow?: string; mirror?: RemotePosition | null;
  /** How the outline groups this cut's scenes. */
  sections?: OutlineSection[];
  /** The presenter's own stage: connect straight away, so the room can follow from the first slide. */
  live?: boolean;
  /**
   * Someone with no stage to follow, who gets none of the presenter's tools. Waiting, they have
   * the title slide and nothing more; browsing, after a talk, the whole deck.
   */
  visitor?: 'waiting' | 'browsing';
  /** Which cut of the talk `scenes` is. The stage tells its notes window and followers. */
  talk?: string;
  /** Told when the notes window asks for a different cut, or a follower finds the stage is giving one. */
  onTalk?: (talk: string) => void;
  /** With `mirror`: jump to each place instead of playing the step that leads to it. */
  still?: boolean;
  /** The talk's demo mode, for the stage and those following or visiting. A talk without modes has none. */
  keeper?: ModeKeeper;
  /** Every scene of this cut, when `scenes` leaves some out because of the demo mode. */
  whole?: Scene[];
}) {
  const config = useTalk();
  const waiting = visitor === 'waiting';
  const copy = follow !== undefined || mirror !== undefined || visitor !== undefined;
  const fixed = mirror !== undefined;
  // A copy inside the notes window leaves the address bar alone: there are two of them in it.
  const [placed, setPosition] = useState<Position>(() => (mirror !== undefined || follow !== undefined || waiting ? { scene: 0, step: 0 } : fromHash(scenes, whole)));
  let position = placed;
  // Changing the demo mode changes which scenes there are, in the middle of the talk. Stay on the same
  // one, or go to the next if it is left out, and come back if the mode is changed back before moving on.
  const [listing, setListing] = useState<Listing>({ scenes });
  if (listing.scenes !== scenes) {
    const { id } = listing.scenes[placed.scene];
    const { moved } = listing;
    const back = moved?.to === id && placed.step === 0 ? scenes.findIndex((s) => s.id === moved.id) : -1;
    position = moved && back !== -1 ? clamp(scenes, { scene: back, step: moved.step }) : carry(listing.scenes, scenes, whole, placed);
    const to = scenes[position.scene].id;
    setListing({ scenes, moved: to !== id && back === -1 ? { id, step: placed.step, to } : undefined });
    if (position !== placed) setPosition(position);
  }
  const [blank, setBlank] = useState(false);
  /** Set when the browser refused to open the notes window, to offer it as a link instead. */
  const [notesBlocked, setNotesBlocked] = useState(false);
  const [audienceCode, setAudienceCode] = useState(false);
  // The outline of every scene is for the presenter, and for anyone reading the deck after a talk;
  // not for someone following live, who goes where the stage goes.
  const canOutline = !fixed && (!copy || visitor === 'browsing');
  const [outline, setOutline] = useState(false);

  // Someone following goes where the stage goes, may go back over what has been covered, and
  // may not go past it. Going back stops them following until they ask to catch up.
  /** Where the stage is now, and the furthest it has been. Null until the stage says. */
  const stageAt = useRef<Position | null>(null);
  // Until the stage says where it is, a visitor has the title slide and nothing more.
  const covered = useRef<Position | null>(follow !== undefined || waiting ? { scene: 0, step: 0 } : null);
  const inStep = useRef(true);
  const [synced, setSynced] = useState(true);

  const stage = useRef<HTMLDivElement>(null);
  const current = useRef(position);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const playing = useRef<gsap.core.Tween | null>(null);
  /** True only for a single forward step within a scene; everything else jumps. */
  const animateNext = useRef(false);

  const scene = scenes[position.scene];

  // The places kept outside the state follow the scenes too. This has to run before the effects below.
  const carried = useRef(scenes);
  useLayoutEffect(() => {
    const from = carried.current;
    if (from === scenes) return;
    carried.current = scenes;
    current.current = position;
    if (covered.current) covered.current = carry(from, scenes, whole, covered.current);
    if (stageAt.current) stageAt.current = carry(from, scenes, whole, stageAt.current);
  });

  // Demo modes. The stage plays a recorded demo's video and says how it is going; the others keep to it.
  const kept = useSyncExternalStore<KeptMode | undefined>(keeper?.subscribe ?? NOTHING_KEPT, () => keeper?.read());
  const recorded = isRecorded(keeper?.modes, kept?.mode);
  const presenting = keeper !== undefined && !copy;
  /** The way to work the video on stage, while there is one. */
  const player = useRef<((action: VideoAction) => void) | null>(null);
  const [reported, setReport] = useState<VideoReport>();
  /** What the stage says its video is doing, on a follower's copy. */
  const [lead, setLead] = useState<VideoReport>();
  const ownVideo = recorded && reported?.scene === scene.id ? reported : undefined;
  const mirrored = mirror?.video;
  const videoLink = useMemo((): VideoLink => {
    if (fixed) return { role: still ? 'preview' : 'mirror', lead: mirrored?.scene === scene.id ? mirrored : undefined };
    if (follow !== undefined) {
      const waitingForStage: VideoReport = { scene: scene.id, state: 'loading', time: 0, duration: 0 };
      return { role: 'follower', lead: !synced ? undefined : lead?.scene === scene.id ? lead : waitingForStage };
    }
    if (visitor !== undefined) return { role: 'reader' };
    return { role: 'stage', attach: (act) => { player.current = act; }, onReport: setReport };
  }, [fixed, still, mirrored, follow, synced, lead, visitor, scene.id]);

  // The stage holds every video of the cut, whatever the mode, because it may have to go to video
  // with no server to get one from.
  const offersVideo = presenting && live && recordedMode(keeper.modes) !== undefined;
  const videos = useSyncExternalStore(videoShelf.subscribe, videoShelf.readiness);
  const at = whole.findIndex((s) => s.id === scene.id);
  useEffect(() => {
    if (!offersVideo) return;
    videoShelf.want(videoOrder(whole.flatMap((s, index) => (isDemoScene(s) && !s.audienceOnly ? [{ id: s.id, at: index }] : [])), at));
  }, [offersVideo, whole, at]);

  // The audit scripts in presentation/audit read this to visit every step of every scene.
  useEffect(() => {
    (window as unknown as { __deck?: unknown }).__deck = scenes.map((s) => ({
      id: s.id,
      title: s.title,
      steps: s.steps.length,
      notes: [s.notes, ...s.steps.map((step) => step.notes)].map((n) => n ?? ''),
    }));
  }, [scenes]);

  const moveTo = useCallback((next: Position, animate = false) => {
    let target = clamp(scenes, next);
    if (covered.current && after(target, covered.current)) target = covered.current;
    if (stageAt.current) {
      inStep.current = target.scene === stageAt.current.scene && target.step === stageAt.current.step;
      setSynced(inStep.current);
    }
    if (target.scene === current.current.scene && target.step === current.current.step) return;
    setListing((was) => (was.moved ? { scenes: was.scenes } : was));
    animateNext.current = animate;
    current.current = target;
    setPosition(target);
    // The code for following along is for a pause, such as the title slide; moving on puts it away.
    setAudienceCode(false);
  }, [scenes]);

  const next = useCallback(() => {
    const { scene: s, step } = current.current;
    if (step < scenes[s].steps.length) moveTo({ scene: s, step: step + 1 }, true);
    else if (s < scenes.length - 1) moveTo({ scene: s + 1, step: 0 });
  }, [scenes, moveTo]);

  const previous = useCallback(() => {
    const { scene: s, step } = current.current;
    if (step > 0) moveTo({ scene: s, step: step - 1 });
    else if (s > 0) moveTo({ scene: s - 1, step: scenes[s - 1].steps.length });
  }, [scenes, moveTo]);

  // A phone opened from the pairing code reads the notes and sends next and back.
  const onCommand = useCallback((command: RemoteCommand) => {
    if (command.action === 'next') next();
    else if (command.action === 'previous') previous();
    else if (command.action === 'audience-code') setAudienceCode((value) => !value);
    else if (command.action === 'talk') onTalk?.(command.talk);
    else if (command.action === 'mode') keeper?.choose(command.mode);
    else if (command.action === 'toggle-video') keeper?.toggle();
    else if (command.action === 'video') player.current?.(command.do);
    else {
      const place = nearest(scenes, whole, command.scene, command.step);
      if (place) moveTo(place);
    }
  }, [scenes, whole, next, previous, moveTo, onTalk, keeper]);
  const remote = useStageRemote({
    scene: scene.id, step: position.step, audienceCode, talk, finished: position.scene === scenes.length - 1,
    ...(presenting ? { mode: kept?.mode, modeSaved: kept?.saved, video: ownVideo, videos: offersVideo ? videos : undefined } : {}),
  }, onCommand, !copy, presenting ? (status) => keeper.heard(status) : undefined);
  const { pair } = remote;
  // While a demo is on stage, the audience is sent what it looks like.
  useDemoBroadcast(stage, remote.token, scene.id, !copy);
  useEffect(() => {
    if (live && !copy) pair();
  }, [live, copy, pair]);

  // A live demo's fields are left alone by password managers, so none puts a pop-up on the projector.
  const sceneBox = useRef<HTMLDivElement>(null);
  const isDemo = isDemoScene(scene);
  useEffect(() => {
    if (!isDemo || !sceneBox.current) return;
    return keepPasswordManagersOut(sceneBox.current);
  }, [isDemo, scene.id]);

  // An audience member's copy goes where the stage goes, until they go back to look at something.
  useEffect(() => {
    if (!follow) return;
    return listen(follow, 'audience', {
      onDemo: (demo) => showDemo(demo.scene, demo.html),
      onPosition: (place) => {
        if (place.talk !== undefined && place.talk !== talk) {
          onTalk?.(place.talk);
          return;
        }
        if (keeper && place.mode !== undefined && place.mode !== keeper.read().mode) {
          // The scenes change with the mode, and listening again then brings this same place back.
          const relisted = isRecorded(keeper.modes, place.mode) !== isRecorded(keeper.modes, keeper.read().mode);
          keeper.adopt(place.mode);
          if (relisted) return;
        }
        if (keeper) setLead(place.video);
        const index = scenes.findIndex((s) => s.id === place.scene);
        if (index === -1) return;
        const reached = clamp(scenes, { scene: index, step: place.step });
        const was = inStep.current;
        stageAt.current = reached;
        if (!covered.current || after(reached, covered.current)) covered.current = reached;
        const { scene: s, step } = current.current;
        if (was) moveTo(reached, index === s && reached.step === step + 1);
        else if (reached.scene === s && reached.step === step) {
          // The stage has come to where they are: they are following again.
          inStep.current = true;
          setSynced(true);
        }
      },
    });
  }, [follow, scenes, moveTo, talk, onTalk, keeper]);

  // The copy in the notes window is put wherever that window says.
  const mirrorScene = mirror?.scene;
  const mirrorStep = mirror?.step;
  useEffect(() => {
    if (mirrorScene === undefined || mirrorStep === undefined) return;
    const index = scenes.findIndex((s) => s.id === mirrorScene);
    if (index === -1) return;
    const { scene: s, step } = current.current;
    moveTo({ scene: index, step: mirrorStep }, !still && index === s && mirrorStep === step + 1);
  }, [mirrorScene, mirrorStep, scenes, moveTo, still]);

  // The notes window is the remote's own page, opened on this computer. A phone is paired from
  // inside it, so the code that controls the talk is never put on the stage.
  const openNotes = useCallback(() => {
    const opened = window.open(remoteUrl(pair()), 'talk-notes', 'popup,width=1440,height=900');
    setNotesBlocked(!opened);
  }, [pair]);

  // Compile the scene's steps into one timeline whenever the scene changes.
  useLayoutEffect(() => {
    const context = gsap.context(() => {
      const master = gsap.timeline({ paused: true });
      master.addLabel('s0', 0);
      scene.steps.forEach((step, index) => {
        const stepTimeline = gsap.timeline();
        step.build?.(stepTimeline);
        // A step with no animation still needs its own moment on the timeline.
        if (stepTimeline.duration() === 0) stepTimeline.to({}, { duration: 0.01 });
        master.add(stepTimeline);
        master.addLabel(`s${index + 1}`, master.duration());
      });
      master.seek(`s${current.current.step}`, false);
      timeline.current = master;
    }, stage);
    return () => {
      playing.current?.kill();
      playing.current = null;
      timeline.current = null;
      context.revert();
    };
  }, [scene]);

  // Play or jump to the current step.
  useLayoutEffect(() => {
    const master = timeline.current;
    if (!master) return;
    const label = `s${position.step}`;
    if (animateNext.current) {
      // A second click while a step is still playing finishes it at once, then plays the next.
      if (playing.current?.isActive()) {
        playing.current.kill();
        master.seek(`s${position.step - 1}`, false);
      }
      playing.current = master.tweenTo(label, { ease: 'none' });
    } else {
      playing.current?.kill();
      master.pause();
      master.seek(label, false);
    }
    animateNext.current = false;
  }, [position]);

  // A scene's idle loop plays only while it sits at its opening state. Leaving that state reverts
  // the loop before the next step plays (React runs every cleanup before the new effects), so
  // the step starts from exactly the opening state.
  const idling = position.step === 0 && scene.idle !== undefined && !fixed && !prefersStill();
  useLayoutEffect(() => {
    const idle = scene.idle;
    if (!idling || !idle) return;
    const context = gsap.context(() => idle(gsap.timeline({ repeat: -1 })), stage);
    return () => context.revert();
  }, [scene, idling]);

  // Keep the URL in step with the stage, and follow the URL if it is edited.
  useEffect(() => {
    if (fixed) return;
    const hash = `#/${scene.id}/${position.step}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  }, [scene, position.step, fixed]);

  useEffect(() => {
    if (fixed) return;
    const onHashChange = () => moveTo(fromHash(scenes, whole));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [scenes, whole, moveTo, fixed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (fixed || event.metaKey || event.ctrlKey || event.altKey) return;
      const typing = isTyping(event.target);
      const onControl = isControl(event.target);
      let handled = true;
      switch (event.key) {
        // Clickers send Page Down and Page Up. They always work, even while typing in a demo.
        case 'PageDown': next(); break;
        case 'PageUp': previous(); break;
        case 'ArrowRight': if (typing) return; next(); break;
        case 'ArrowLeft': if (typing) return; previous(); break;
        case ' ':
        case 'Enter': if (typing || onControl) return; next(); break;
        case 'Backspace': if (typing) return; previous(); break;
        case 'Home': if (typing) return; moveTo({ scene: 0, step: 0 }); break;
        case 'End': if (typing) return; moveTo({ scene: scenes.length - 1, step: Infinity }); break;
        // Many clickers have a "blank screen" button that sends B or a full stop.
        case 'b': case 'B': case '.': if (typing) return; setBlank((value) => !value); break;
        case 's': case 'S': if (typing || copy) return; openNotes(); break;
        // While the outline is open it has the keyboard; see Outline.tsx.
        case 'o': case 'O': case 'Escape': if (typing || !canOutline) return; setOutline(true); break;
        case 'a': case 'A': if (typing || copy) return; pair(); setAudienceCode((value) => !value); break;
        // For a talk with demo modes: V for video in place of the demos, and back; P and R work the video.
        case 'v': case 'V': if (typing || !presenting) return; keeper.toggle(); break;
        case 'p': case 'P': if (typing || !ownVideo) return; player.current?.(ownVideo.state === 'playing' ? 'pause' : 'play'); break;
        case 'r': case 'R': if (typing || !ownVideo) return; player.current?.('replay'); break;
        case 'f': case 'F':
          if (typing) return;
          if (document.fullscreenElement) void document.exitFullscreen();
          else void document.documentElement.requestFullscreen();
          break;
        default: handled = false;
      }
      if (handled) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scenes, next, previous, moveTo, pair, openNotes, copy, fixed, canOutline, keeper, presenting, ownVideo]);

  // On a touch screen with no keyboard, a tap on the right two thirds advances and a tap on the
  // left third goes back. Mice are left alone: the demos are full of things to click.
  useEffect(() => {
    const element = stage.current;
    if (!element || fixed) return;
    let down: { x: number; y: number; time: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      down = event.pointerType === 'touch' && event.isPrimary ? { x: event.clientX, y: event.clientY, time: event.timeStamp } : null;
    };
    const onPointerUp = (event: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || isInteractive(event.target)) return;
      // A drag or a long press is not a tap.
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12 || event.timeStamp - start.time > 600) return;
      const { left, width } = element.getBoundingClientRect();
      if (event.clientX - left < width / 3) previous();
      else next();
    };
    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointerup', onPointerUp);
    return () => {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointerup', onPointerUp);
    };
  }, [next, previous, fixed]);


  return (
    <>
      <Stage ref={stage}>
        <div className="scene" key={scene.id} ref={sceneBox}>
          <VideoContext value={videoLink}><scene.View /></VideoContext>
        </div>
        {audienceCode && remote.follow && position.scene === 0 && <AudienceCode follow={remote.follow} beside />}
        {config.url && <div className="talk-url">{config.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</div>}
        <div className="progress" aria-hidden="true">
          {position.scene + 1}/{scenes.length} · {position.step}/{scene.steps.length}
        </div>
      </Stage>
      {notesBlocked && remote.token && (
        <aside className="notes-blocked" data-presenter>
          The browser blocked the notes window.
          <a href={remoteUrl(remote.token)} target="talk-notes" rel="opener" onClick={() => setNotesBlocked(false)}>Open the notes</a>
          <button type="button" onClick={() => setNotesBlocked(false)}>Dismiss</button>
        </aside>
      )}
      {audienceCode && remote.follow && position.scene !== 0 && <AudienceCode follow={remote.follow} />}
      {waiting && <p className="sync-prompt waiting">The talk has not started yet</p>}
      {follow !== undefined && !synced && (
        <button type="button" className="sync-prompt" onClick={() => { if (stageAt.current) moveTo(stageAt.current); }}>
          Sync with {config.speaker}
        </button>
      )}
      {visitor === 'browsing' && !outline && (
        <button type="button" className="sync-prompt outline-open" onClick={() => setOutline(true)}>Outline</button>
      )}
      {outline && canOutline && (
        <Outline
          scenes={scenes}
          current={position}
          onPick={(place) => moveTo(place)}
          onClose={() => setOutline(false)}
          live={isDemoScene}
          liveLabel={recorded ? 'Video' : undefined}
          sections={sections}
          label={talk ? `${cutLabel(config, talk)}${recorded && kept ? ` · ${keeper?.modes.modes[kept.mode].label}` : ''}` : undefined}
        />
      )}
      {blank && <div className="blank" />}
    </>
  );
}
