/**
 * Starts a talk. The same app is the stage, the presenter's notes window or phone (opened from the
 * pairing code), and the copy an audience member follows on their own screen (opened from the code
 * shown to the room, or by typing the talk's address).
 */
import { StrictMode, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { isCut, TalkProvider, type TalkConfig } from './config.ts';
import { Deck } from './Deck.tsx';
import { demoVideo } from './demo/DemoVideo.tsx';
import { checkDemoModes, chooseDemoMode, fetchDemoMode, isDemoMode, isRecorded } from './modes.ts';
import { recordedScenes, recordedSections } from './recorded.ts';
import { Claim } from './remote/Claim.tsx';
import { registerDevice, useDevice } from './remote/device.ts';
import { followFromUrl, liveTalk, tokenFromUrl } from './remote/link.ts';
import { loadRemembered, ModeKeeper, saveRemembered } from './remote/modeKeeper.ts';
import { Remote } from './remote/Remote.tsx';
import { withoutDemos } from './watchDemo.tsx';

/**
 * Someone who opens the talk's own address, and is not the presenter, is taken to follow the
 * presenter's stage whenever it is open. With no stage to follow they wait on the title slide, or
 * read the deck after a talk, and are told the talk's demo mode, if it has modes.
 */
function useLiveFollow(enabled: boolean, keeper: ModeKeeper | undefined): string | null {
  const [live, setLive] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const check = async () => {
      const { follow: found, mode } = await liveTalk();
      if (stopped) return;
      // A stage that has gone away is not a reason to let go: it may only be reloading.
      if (found) setLive(found);
      // With a stage to follow, the stage says which mode it is in.
      else if (mode !== undefined) keeper?.adopt(mode);
    };
    void check();
    const timer = window.setInterval(check, 5000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [enabled, keeper]);
  return enabled ? live : null;
}

const NEVER = () => () => undefined;

/** The stage, or a follower's copy of it. A browser not allowed into the demos gets a placeholder. */
function Talk({ config, chosen, follow, solo, keeper }: { config: TalkConfig; chosen: string; follow: string | null; solo: boolean; keeper?: ModeKeeper }) {
  const { owner, demos, browse } = useDevice();
  const [talk, setTalk] = useState<string>(chosen);
  const live = useLiveFollow(follow === null && !owner, keeper);
  const following = follow ?? live ?? undefined;
  const recorded = useSyncExternalStore(keeper?.subscribe ?? NEVER, () => isRecorded(config.demoModes, keeper?.read().mode));
  const whole = config.cuts[talk];
  const scenes = useMemo(() => (recorded ? recordedScenes(whole, demoVideo) : demos ? whole : withoutDemos(whole)), [whole, demos, recorded]);
  const sections = useMemo(() => (recorded ? recordedSections(config.sections?.[talk], whole, scenes) : config.sections?.[talk]), [config, talk, whole, scenes, recorded]);
  // With no stage to follow, a visitor waits on the title slide, or reads the deck once a talk has ended.
  const visitor = owner || following !== undefined ? undefined : browse ? 'browsing' : 'waiting';
  const followingNow = following !== undefined;
  const onTalk = useCallback((told: string) => {
    if (!isCut(config, told)) return;
    setTalk(told);
    if (followingNow) return;
    // Keep the stage's choice in its address, so a reload gives the same talk.
    const url = new URL(window.location.href);
    url.searchParams.set('talk', told);
    window.history.replaceState(null, '', url);
  }, [config, followingNow]);
  // A different cut, starting to follow, or being made a presenter's screen (or no longer one)
  // is a different deck: start it afresh.
  return (
    <Deck
      key={`${talk}:${following ?? ''}:${owner ? 'stage' : visitor}`}
      scenes={scenes}
      whole={whole}
      sections={sections}
      talk={talk}
      live={owner && !solo}
      visitor={visitor}
      follow={following}
      onTalk={onTalk}
      keeper={keeper}
    />
  );
}

/** Draws the talk into `#root`. Call it once, from the talk's `main.tsx`. */
export function mountTalk(config: TalkConfig, root: HTMLElement = document.getElementById('root')!): void {
  if (!isCut(config, config.defaultCut)) throw new Error(`The default cut "${config.defaultCut}" is not one of the talk's cuts`);
  if (config.demoModes) checkDemoModes(config.demoModes);
  document.title = config.title;
  const remote = tokenFromUrl();
  const follow = followFromUrl();
  const params = new URLSearchParams(window.location.search);
  // The stage's cut is in its address (/?talk=60), where the notes window's "Talk length" puts it.
  // Everything else is told by the stage.
  const asked = params.get('talk');
  const chosen = isCut(config, asked) ? asked : config.defaultCut;
  // The audit scripts open a presenter's stage of their own. With ?solo it keeps to itself, so
  // nobody in the room is taken to follow an audit.
  const solo = params.has('solo');

  // Register this browser before drawing anything, so that whoever opens the stage first owns it:
  // by the time a code is on screen for anyone else to scan, that has already happened.
  // An audit's stage is let in by the stage key; it must not count as the first to open the stage.
  const registered = registerDevice(remote || solo ? 'presenter' : follow ? 'audience' : 'stage');
  // The demo mode is asked for before drawing too, so a talk in recorded mode never flashes a live demo.
  const { demoModes } = config;
  const asking = demoModes && !remote ? fetchDemoMode() : null;
  void Promise.all([registered, asking]).then(([, initial]) => {
    // An audit or a recording keeps its mode to itself, and may name one (/?solo&mode=recorded).
    const named = params.get('mode');
    const fixed = demoModes && solo ? (isDemoMode(demoModes, named) ? named : initial?.mode ?? demoModes.defaultMode) : undefined;
    const keeper = demoModes && !remote
      ? new ModeKeeper({ modes: demoModes, initial, fixed, load: loadRemembered, save: saveRemembered, send: chooseDemoMode })
      : undefined;
    createRoot(root).render(
      <StrictMode>
        <TalkProvider value={config}>
          {remote ? <Remote token={remote} /> : <><Talk config={config} chosen={chosen} follow={follow} solo={solo} keeper={keeper} /><Claim /></>}
        </TalkProvider>
      </StrictMode>,
    );
  });
}
