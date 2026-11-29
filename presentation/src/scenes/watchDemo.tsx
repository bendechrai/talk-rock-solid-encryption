import { useLayoutEffect, useRef } from 'react';
import { SceneTitle } from '../art/html.tsx';
import type { Scene } from '../engine/types.ts';
import { useDemoPicture } from '../remote/demoMirror.ts';
import '../demo/demo.css';

/**
 * A demo as someone following sees it: what is on the presenter's screen, to look at and not to
 * touch. Until the stage has sent a picture, a line saying where the demo is.
 */
function WatchView({ id }: { id: string }) {
  const picture = useDemoPicture(id);
  const frame = useRef<HTMLDivElement>(null);

  // Put each panel back where the presenter has it scrolled.
  useLayoutEffect(() => {
    frame.current?.querySelectorAll<HTMLElement>('[data-scroll]').forEach((element) => {
      element.scrollTop = Number(element.dataset.scroll);
    });
  }, [picture]);

  if (picture === undefined) {
    return (
      <>
        <SceneTitle>Live demo</SceneTitle>
        <p className="watch-demo">This one is happening on the big screen.</p>
      </>
    );
  }
  return <div ref={frame} className="demo-mirror" inert aria-label="The live demo, as shown on stage" dangerouslySetInnerHTML={{ __html: picture }} />;
}

/**
 * The talk as an audience member follows it. The demos are live on the presenter's laptop and all
 * share one server, so a follower is not given a second set of phones that would write into the
 * chat on stage: they are shown what the presenter's looks like. See `remote/demoMirror.ts`.
 */
export function withoutDemos(scenes: Scene[]): Scene[] {
  return scenes.map((scene) => (scene.id.startsWith('demo-') ? { ...scene, View: () => <WatchView id={scene.id} /> } : scene));
}
