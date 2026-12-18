/**
 * Which demo mode the talk is in, as the talk's server knows it. The server's word is what a mode
 * allows: the slides only change what they show, so a talk that must not take free text checks here.
 *
 * The choice is written down, so a restart comes back in the same mode. Where nothing can be written
 * (or what was written is lost with the machine) the server starts in the default and says nobody has
 * chosen, and an open stage tells it again what the presenter chose.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkDemoModes, isDemoMode, isRecorded, type DemoModes, type DemoModeStatus } from '../src/modes.ts';

export interface DemoModeOptions {
  /** Where to write the choice down: beside the stage key is a good place. Leave it out to keep it in memory only. */
  path?: string;
  /**
   * Told each time the mode changes, before anyone else is. It is not called at startup, so read
   * `mode` then. Something going wrong in it is logged and does not stop the change.
   */
  onChange?: (mode: string, before: string) => void | Promise<void>;
}

export class DemoModeState {
  private status: DemoModeStatus;
  private readonly watchers = new Set<(status: DemoModeStatus) => void>();

  constructor(readonly config: DemoModes, private readonly options: DemoModeOptions = {}) {
    checkDemoModes(config);
    const saved = this.load();
    this.status = { mode: saved ?? config.defaultMode, chosen: saved !== null, run: randomUUID(), change: 0 };
  }

  /** The mode that is on now. */
  get mode(): string {
    return this.status.mode;
  }

  /** Whether the demos are being given from video, so nothing live is wanted from the audience. */
  get recorded(): boolean {
    return isRecorded(this.config, this.status.mode);
  }

  read(): DemoModeStatus {
    return { ...this.status };
  }

  /** Change the mode. The remote's routes do this for the presenter; false for a mode the talk does not have. */
  set(mode: unknown): boolean {
    if (!isDemoMode(this.config, mode)) return false;
    const before = this.status.mode;
    if (this.status.chosen && before === mode) return true;
    this.status = { ...this.status, mode, chosen: true, change: this.status.change + 1 };
    this.persist();
    if (before !== mode) this.announce(mode, before);
    for (const watcher of this.watchers) watcher(this.read());
    return true;
  }

  /** Hear every change. Returns the way to stop. */
  watch(watcher: (status: DemoModeStatus) => void): () => void {
    this.watchers.add(watcher);
    return () => { this.watchers.delete(watcher); };
  }

  private announce(mode: string, before: string): void {
    const failed = (error: unknown) => console.error(`The talk could not act on the demo mode changing to "${mode}":`, error);
    try {
      void Promise.resolve(this.options.onChange?.(mode, before)).catch(failed);
    } catch (error) {
      failed(error);
    }
  }

  private load(): string | null {
    const { path } = this.options;
    if (!path || !existsSync(path)) return null;
    try {
      const { mode } = JSON.parse(readFileSync(path, 'utf8')) as { mode?: unknown };
      if (isDemoMode(this.config, mode)) return mode;
      console.error(`${path} names a demo mode this talk does not have; starting in the default.`);
    } catch (error) {
      console.error(`Could not read ${path}; starting in the default demo mode.`, error);
    }
    return null;
  }

  private persist(): void {
    const { path } = this.options;
    if (!path) return;
    try {
      mkdirSync(dirname(path), { recursive: true });
      // Written whole and then moved into place, so a crash cannot leave half a file.
      writeFileSync(`${path}.new`, `${JSON.stringify({ mode: this.status.mode })}\n`);
      renameSync(`${path}.new`, path);
    } catch (error) {
      console.error(`Could not write the demo mode to ${path}; it will not outlive this run.`, error);
    }
  }
}
