/**
 * The demos' videos, held by the stage.
 *
 * The stage fetches every video of the cut into memory as soon as the talk opens, the next one first,
 * so that a video starts with no gap and still plays when the server or the network has gone.
 */
import type { VideoReadiness } from '../remote/link.ts';

/** Where a demo scene's video and its first frame are served from. */
export function videoFile(scene: string, extension: 'mp4' | 'jpg' = 'mp4'): string {
  return `${import.meta.env?.BASE_URL ?? '/'}demos/${scene}.${extension}`;
}

interface Held {
  state: 'waiting' | 'loading' | 'ready' | 'missing';
  video?: string;
  poster?: string;
  /** Not before this time, by `Date.now()`, for one that could not be had. */
  retryAt: number;
}

const RETRY_MS = 10_000;

export class VideoShelf {
  private readonly held = new Map<string, Held>();
  /** The scenes wanted, the most urgent first. */
  private wanted: string[] = [];
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private report: VideoReadiness = { ready: 0, total: 0, missing: [] };
  private readonly watchers = new Set<() => void>();

  constructor(private readonly get: (url: string) => Promise<Response> = (url) => fetch(url), private readonly retryMs = RETRY_MS) {}

  readonly subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => { this.watchers.delete(watcher); };
  };

  readonly readiness = (): VideoReadiness => this.report;

  /** Fetch these scenes' videos, in this order, one at a time. Those already here stay. */
  want(scenes: string[]): void {
    this.wanted = scenes;
    for (const scene of scenes) if (!this.held.has(scene)) this.held.set(scene, { state: 'waiting', retryAt: 0 });
    this.changed();
    void this.fill();
  }

  /** The addresses to play a scene from: the copy held here, or the server's if it has not come yet. */
  source(scene: string): { video: string; poster: string } {
    const held = this.held.get(scene);
    return { video: held?.video ?? videoFile(scene), poster: held?.poster ?? videoFile(scene, 'jpg') };
  }

  private async fill(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.timer);
    for (;;) {
      const next = this.wanted.map((scene) => ({ scene, held: this.held.get(scene)! })).find(({ held }) => held.state !== 'ready' && held.retryAt <= Date.now());
      if (!next) break;
      await this.fetch(next.scene, next.held);
    }
    this.busy = false;
    // Try again later for any that would not come: the network may be back, or the video recorded since.
    if (this.wanted.some((scene) => this.held.get(scene)?.state !== 'ready')) this.timer = setTimeout(() => void this.fill(), this.retryMs);
  }

  private async fetch(scene: string, held: Held): Promise<void> {
    if (held.state !== 'missing') held.state = 'loading';
    try {
      const response = await this.get(videoFile(scene));
      // A dev server answers an address it does not know with the talk's own page.
      if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('video/')) {
        held.state = response.status >= 500 ? 'waiting' : 'missing';
      } else {
        const video = await response.blob();
        const poster = await this.get(videoFile(scene, 'jpg')).then((r) => (r.ok && r.headers.get('content-type')?.startsWith('image/') ? r.blob() : null), () => null);
        held.video = URL.createObjectURL(video);
        if (poster) held.poster = URL.createObjectURL(poster);
        held.state = 'ready';
      }
    } catch {
      held.state = 'waiting';
    }
    if (held.state !== 'ready') held.retryAt = Date.now() + this.retryMs;
    this.changed();
  }

  private changed(): void {
    const of = (state: Held['state']) => this.wanted.filter((scene) => this.held.get(scene)?.state === state);
    const next = { ready: of('ready').length, total: this.wanted.length, missing: of('missing') };
    if (JSON.stringify(next) === JSON.stringify(this.report)) return;
    this.report = next;
    for (const watcher of this.watchers) watcher();
  }
}

export const videoShelf = new VideoShelf();

/** The demo scenes to have videos for, from the one on stage onwards and then the ones before it. */
export function videoOrder(demos: { id: string; at: number }[], current: number): string[] {
  return [...demos.filter(({ at }) => at >= current), ...demos.filter(({ at }) => at < current)].map(({ id }) => id);
}
