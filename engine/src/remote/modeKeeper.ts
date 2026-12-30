/**
 * The demo mode as one open copy of the talk has it.
 *
 * On the presenter's stage a choice takes effect at once and the server is told after, so switching
 * to video works with no server at all. Until the server has heard, the stage's choice stands, and it
 * keeps trying. Once it has, the server's word is followed, so a change made on the talk's admin page
 * or another of the presenter's stages arrives here too.
 *
 * Every other copy only adopts what it is told.
 */
import { isDemoMode, isRecorded, liveMode, recordedMode, type ChooseResult, type DemoModes, type DemoModeStatus } from '../modes.ts';

/** What this tab remembers across a reload. */
export interface Remembered {
  mode: string;
  /** True while the server has not been told of it. */
  untold: boolean;
}

export interface KeeperOptions {
  modes: DemoModes;
  /** What the server said as the page loaded, or null if it did not answer. */
  initial: DemoModeStatus | null;
  load: () => Remembered | null;
  save: (remembered: Remembered) => void;
  send: (mode: string) => Promise<ChooseResult>;
  /** Hold this mode whatever the server says, and never tell it. For audits and recordings. */
  fixed?: string;
  retryMs?: number;
}

export interface KeptMode {
  mode: string;
  /** False while the server has not been told of the mode the stage is in. */
  saved: boolean;
}

export class ModeKeeper {
  readonly modes: DemoModes;
  private now: KeptMode;
  private latest: DemoModeStatus | null;
  /** The live mode last in use here, to go back to from video. */
  private lastLive: string | undefined;
  private sending = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly watchers = new Set<() => void>();

  constructor(private readonly options: KeeperOptions) {
    const { modes, initial, fixed } = options;
    this.modes = modes;
    this.latest = initial;
    this.now = { mode: fixed ?? modes.defaultMode, saved: true };
    if (fixed !== undefined) return;
    const remembered = this.remembered();
    // A choice the server never heard, or has since lost, still stands.
    if (remembered && (remembered.untold || initial?.chosen === false)) this.now = { mode: remembered.mode, saved: false };
    else if (initial && isDemoMode(modes, initial.mode)) this.now = { mode: initial.mode, saved: true };
    else if (remembered) this.now = { mode: remembered.mode, saved: true };
    this.noteLive();
  }

  readonly subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => { this.watchers.delete(watcher); };
  };

  readonly read = (): KeptMode => this.now;

  /** The presenter chose a mode, on this stage or by a command to it. */
  choose(mode: string): void {
    if (this.options.fixed !== undefined || !isDemoMode(this.modes, mode)) return;
    this.set({ mode, saved: false });
    this.options.save({ mode, untold: true });
    void this.tell();
  }

  /** Video if the demos are live, and back to the live mode last in use if they are not. */
  toggle(): void {
    const mode = isRecorded(this.modes, this.now.mode) ? this.lastLive ?? liveMode(this.modes) : recordedMode(this.modes);
    if (mode !== undefined) this.choose(mode);
  }

  /** A copy that is not the stage is told which mode the stage, or the server, is in. */
  adopt(mode: string): void {
    if (this.options.fixed === undefined && isDemoMode(this.modes, mode)) this.set({ mode, saved: true });
  }

  /** The stage hears from the server: as it connects, and at every change. */
  heard(status: DemoModeStatus): void {
    if (this.options.fixed !== undefined) return;
    this.latest = status;
    if (this.now.saved && !status.chosen) {
      // The server has lost what was chosen, as after a restart with nowhere to keep it. Remind it.
      const remembered = this.remembered();
      if (remembered && remembered.mode !== status.mode) this.set({ mode: remembered.mode, saved: false });
    }
    if (this.now.saved) this.follow(status);
    else void this.tell();
  }

  private follow(status: DemoModeStatus): void {
    if (!isDemoMode(this.modes, status.mode)) return;
    this.set({ mode: status.mode, saved: true });
    if (status.chosen) this.options.save({ mode: status.mode, untold: false });
  }

  private async tell(): Promise<void> {
    if (this.sending) return;
    clearTimeout(this.retry);
    this.sending = true;
    const { mode } = this.now;
    const answer = await this.options.send(mode);
    this.sending = false;
    if (this.now.mode !== mode) return this.tell(); // Changed again while the server was being told.
    if (!answer.ok) {
      this.retry = setTimeout(() => void this.tell(), this.options.retryMs ?? 3000);
      return;
    }
    // Somebody else's change may have come in while this one was on its way: the later of the two stands.
    const { latest } = this;
    const later = latest && latest.run === answer.status.run && latest.change > answer.status.change;
    this.follow(later ? latest : answer.status);
  }

  private remembered(): Remembered | null {
    const remembered = this.options.load();
    return remembered && isDemoMode(this.modes, remembered.mode) ? remembered : null;
  }

  private set(next: KeptMode): void {
    if (next.mode === this.now.mode && next.saved === this.now.saved) return;
    this.now = next;
    this.noteLive();
    for (const watcher of this.watchers) watcher();
  }

  private noteLive(): void {
    if (!isRecorded(this.modes, this.now.mode)) this.lastLive = this.now.mode;
  }
}

const STORED = 'talk:demo-mode';

/** This tab's memory of the mode, kept the way the pairing token is. */
export function loadRemembered(): Remembered | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORED) ?? 'null') as Partial<Remembered> | null;
    return typeof saved?.mode === 'string' ? { mode: saved.mode, untold: saved.untold === true } : null;
  } catch {
    return null;
  }
}

export function saveRemembered(remembered: Remembered): void {
  try {
    sessionStorage.setItem(STORED, JSON.stringify(remembered));
  } catch {
    // Without storage the server's record is the only one.
  }
}
