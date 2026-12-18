/**
 * Which browsers may use the demos.
 *
 * Every browser that opens the talk is given a device id, in a cookie, on its first page load.
 * The first one to open the stage itself becomes the presenter's device. From then on the demo
 * endpoints answer only the presenter's devices and any device the presenter has let in, so a
 * room full of people following along cannot write into the chat on stage.
 *
 * Until a stage has been opened nothing is locked: a fresh checkout behaves as it always did.
 *
 * This guards who may use the demo at all. It is deliberately not part of the demo: inside it,
 * the chat endpoints still answer whoever asks, which is the point they are there to make.
 *
 * The record is kept next to the database so a restart does not hand the stage to whoever
 * reloads first. Beside it is a stage key, made on first start. Anyone who can read that file
 * can make their browser a presenter's device as well: that is how the audit scripts get in,
 * and how to move to another laptop.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';

const COOKIE = 'talk_device';
const ID = /^[A-Za-z0-9_-]{43}$/;
const KINDS = ['stage', 'presenter', 'audience'] as const;
type Kind = (typeof KINDS)[number];

interface Saved {
  key: string;
  /** Hashes of the presenter's device ids. The ids themselves are never written down. */
  owners: string[];
  /** Hashes of the devices the presenter has let into the demos. */
  allowed: string[];
  /** True when the demos are open to everyone: by the presenter's choice, or because a talk has ended. */
  open: boolean;
  /**
   * True once a browser has become the presenter's by being the first to open the stage. A
   * browser let in by the stage key does not count, so an audit run before the presenter has
   * opened the talk cannot take that place.
   */
  claimed: boolean;
  /** True when visitors may read the whole deck while no stage is open: set when a talk ends. */
  browse: boolean;
}

interface Seen {
  kind: Kind;
  label: string;
  /** Open event streams, by role. */
  streams: Map<string, number>;
}

export interface DeviceInfo {
  id: string;
  kind: Kind;
  label: string;
  /** What it is connected as right now: stage, remote (a notes window or phone), audience. */
  connected: string[];
  owner: boolean;
  demos: boolean;
  you: boolean;
}

const hash = (id: string) => createHash('sha256').update(id).digest('base64url');
/** The short name the presenter's panel uses for a device. It cannot be turned back into the id. */
const publicId = (hashed: string) => hashed.slice(0, 16);

/** "Safari on iPhone", near enough, for telling devices apart in a list. */
function describe(userAgent: string): string {
  const system = /iPhone/.test(userAgent) ? 'iPhone' : /iPad/.test(userAgent) ? 'iPad' : /Android/.test(userAgent) ? 'Android'
    : /Mac OS X/.test(userAgent) ? 'Mac' : /Windows/.test(userAgent) ? 'Windows' : /Linux/.test(userAgent) ? 'Linux' : 'Unknown device';
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\//.test(userAgent) ? 'Chrome'
    : /Safari\//.test(userAgent) ? 'Safari' : 'Browser';
  return `${browser} on ${system}`;
}

/**
 * Browsers driven by a program say so. On a public address one of them loads the page within
 * minutes of it going up (a screenshot service, a link preview, a scanner), and must not become
 * the presenter by getting there first.
 */
/** How many wrong keys are heard out, in how long, before the rest are turned away. */
const WRONG_ALLOWED = 5;
const WRONG_WINDOW_MS = 60_000;

const AUTOMATED = /headless|bot\b|crawl|spider|preview|lighthouse|puppeteer|playwright|phantom|prerender|screenshot|monitor/i;

export class Devices {
  private saved: Saved;
  /** What finish() changed, so resume() can put it back. Not kept across restarts. */
  private beforeFinish: { browse: boolean } | null = null;
  /** Devices met since this process started, by the hash of their id. */
  private readonly seen = new Map<string, Seen>();

  /** Wrong keys offered lately, as the times they arrived. */
  private wrong: number[] = [];

  /**
   * Pass no path for a record that lives only in memory (used by tests). With a `presenterKey`
   * (TALK_STAGE_KEY, for a copy on a public address) nobody becomes the presenter by arriving
   * first: only by giving that key, and the demos are locked from the start.
   */
  constructor(private readonly path?: string, private readonly presenterKey?: string) {
    this.saved = this.load();
    // Older versions saved what finish() opened: the demos to everyone, with the deck to read. And with a stage
    // key even opening them by hand ends with the process: a public address never comes back from a restart open.
    if (this.keyed || this.saved.browse) this.saved.open = false;
    this.persist();
  }

  private get keyed(): boolean {
    return this.presenterKey !== undefined && this.presenterKey !== '';
  }

  /** Whether `offered` is the stage key. Compared by hash, so its length gives nothing away. */
  private accepts(offered: unknown): boolean {
    if (typeof offered !== 'string' || offered === '') return false;
    const digest = (value: string) => createHash('sha256').update(value).digest();
    return timingSafeEqual(digest(offered), digest(this.keyed ? (this.presenterKey as string) : this.saved.key));
  }

  private load(): Saved {
    const fresh: Saved = { key: randomBytes(32).toString('base64url'), owners: [], allowed: [], open: false, claimed: false, browse: false };
    if (this.path && existsSync(this.path)) {
      try {
        return { ...fresh, ...(JSON.parse(readFileSync(this.path, 'utf8')) as Partial<Saved>) };
      } catch (error) {
        console.error(`Could not read ${this.path}; starting with no presenter's device.`, error);
      }
    }
    return fresh;
  }

  private persist(): void {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    // What the end of a talk opened is not written down, so it ends with this process.
    const saved: Saved = { ...this.saved, open: this.saved.open && !this.beforeFinish };
    writeFileSync(this.path, JSON.stringify(saved, null, 2), { mode: 0o600 });
  }

  /** The hash of the caller's device id, if it has one. */
  private who(c: Context): string | null {
    const id = getCookie(c, COOKIE);
    return id && ID.test(id) ? hash(id) : null;
  }

  private meet(c: Context, hashed: string, kind?: Kind): Seen {
    let device = this.seen.get(hashed);
    if (!device) {
      device = { kind: kind ?? 'audience', label: describe(c.req.header('user-agent') ?? ''), streams: new Map() };
      this.seen.set(hashed, device);
    } else if (kind === 'stage' || (kind === 'presenter' && device.kind === 'audience')) {
      // One browser can be several things at once; show it as the most senior.
      device.kind = kind;
    }
    return device;
  }

  private isOwner(hashed: string | null): boolean {
    return hashed !== null && this.saved.owners.includes(hashed);
  }

  private mayDemo(hashed: string | null): boolean {
    if ((this.saved.owners.length === 0 && !this.keyed) || this.saved.open) return true;
    return hashed !== null && (this.saved.owners.includes(hashed) || this.saved.allowed.includes(hashed));
  }

  /** Whether the caller may use the demo endpoints. */
  allows(c: Context): boolean {
    return this.mayDemo(this.who(c));
  }

  /** Whether the caller is one of the presenter's own browsers. */
  owns(c: Context): boolean {
    return this.isOwner(this.who(c));
  }

  /** Note that the caller has an event stream open, for the presenter's list. Returns the undo. */
  connect(c: Context, role: string): () => void {
    const hashed = this.who(c);
    if (!hashed) return () => undefined;
    const { streams } = this.meet(c, hashed);
    streams.set(role, (streams.get(role) ?? 0) + 1);
    return () => {
      const left = (streams.get(role) ?? 1) - 1;
      if (left > 0) streams.set(role, left);
      else streams.delete(role);
    };
  }

  private status(hashed: string) {
    return { id: publicId(hashed), owner: this.isOwner(hashed), demos: this.mayDemo(hashed), browse: this.saved.browse };
  }

  /** Let visitors read the whole deck while no stage is open, or stop them. */
  setBrowse(browse: boolean): void {
    if (this.saved.browse === browse) return;
    this.saved.browse = browse;
    this.persist();
  }

  /** The talk is over: visitors may read the deck and play with the demos, until the presenter next comes on. */
  finish(): void {
    if (this.saved.browse && this.saved.open) return;
    this.beforeFinish ??= { browse: this.saved.browse };
    this.saved.browse = true;
    this.saved.open = true;
    this.persist();
  }

  /**
   * The presenter went back into the talk after reaching its end, as in a rehearsal: undo what finish() opened.
   * The demos are locked even if they were open before the end. The presenter can open them again from the panel.
   */
  resume(): void {
    if (this.beforeFinish) this.saved.browse = this.beforeFinish.browse;
    this.beforeFinish = null;
    this.saved.open = false;
    this.persist();
  }

  routes(): Hono {
    const routes = new Hono();

    // Called by every copy of the talk as it loads, before anything else.
    routes.post('/', async (c) => {
      const body: unknown = await c.req.json().catch(() => null);
      const asked = (body as { kind?: unknown } | null)?.kind;
      const kind = KINDS.find((k) => k === asked) ?? 'audience';

      let hashed = this.who(c);
      if (!hashed) {
        const id = randomBytes(32).toString('base64url');
        // Not readable by the page's own scripts, and sent only to this site.
        setCookie(c, COOKIE, id, { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 60 * 60 * 24 * 365 });
        hashed = hash(id);
      }
      this.meet(c, hashed, kind);
      // The first browser to open the stage is the presenter's.
      if (kind === 'stage' && !this.keyed && !this.saved.claimed && !AUTOMATED.test(c.req.header('user-agent') ?? '')) {
        this.saved.claimed = true;
        if (!this.saved.owners.includes(hashed)) this.saved.owners.push(hashed);
        this.persist();
      }
      return c.json(this.status(hashed));
    });

    routes.get('/', (c) => {
      const hashed = this.who(c);
      return c.json(hashed ? this.status(hashed) : { id: null, owner: false, demos: this.mayDemo(null), browse: this.saved.browse });
    });

    // Whoever gives the stage key makes this browser a presenter's device. With `takeover` it
    // becomes the only one: that is how the presenter takes the talk back from whatever else has it.
    routes.post('/claim', async (c) => {
      const hashed = this.who(c);
      const body: unknown = await c.req.json().catch(() => null);
      const { key, takeover } = (body ?? {}) as { key?: unknown; takeover?: unknown };
      // A key someone can type is short enough to guess at, so guesses are few.
      const now = Date.now();
      this.wrong = this.wrong.filter((at) => now - at < WRONG_WINDOW_MS);
      if (this.wrong.length >= WRONG_ALLOWED) return c.json({ error: 'Too many tries. Wait a minute.' }, 429);
      if (!hashed || !this.accepts(key)) {
        this.wrong.push(now);
        return c.json({ error: 'Not accepted' }, 403);
      }
      if (takeover === true) this.saved.owners = [hashed];
      else if (!this.saved.owners.includes(hashed)) this.saved.owners.push(hashed);
      // The presenter coming on closes the demos that the end of the last talk opened to everyone.
      this.saved.open = false;
      this.persist();
      return c.json(this.status(hashed));
    });

    // Everything below is for the presenter's devices only.
    routes.use('/all/*', async (c, next) => (this.isOwner(this.who(c)) ? next() : c.json({ error: 'Presenter only' }, 403)));
    routes.use('/all', async (c, next) => (this.isOwner(this.who(c)) ? next() : c.json({ error: 'Presenter only' }, 403)));

    routes.get('/all', (c) => {
      const me = this.who(c);
      const devices: DeviceInfo[] = [];
      for (const [hashed, device] of this.seen) {
        const connected = [...device.streams.keys()];
        const owner = this.isOwner(hashed);
        const chosen = this.saved.allowed.includes(hashed);
        // Devices that have gone away drop off the list, unless they have been given something.
        if (connected.length === 0 && !owner && !chosen) continue;
        devices.push({ id: publicId(hashed), kind: device.kind, label: device.label, connected, owner, demos: this.mayDemo(hashed), you: hashed === me });
      }
      return c.json({ open: this.saved.open, browse: this.saved.browse, devices });
    });

    routes.post('/all/open', async (c) => {
      const body: unknown = await c.req.json().catch(() => null);
      this.saved.open = (body as { open?: unknown } | null)?.open === true;
      this.persist();
      return c.json({ ok: true });
    });

    routes.post('/all/browse', async (c) => {
      const body: unknown = await c.req.json().catch(() => null);
      this.setBrowse((body as { browse?: unknown } | null)?.browse === true);
      return c.json({ ok: true });
    });

    routes.post('/all/:id', async (c) => {
      const hashed = [...this.seen.keys()].find((h) => publicId(h) === c.req.param('id'));
      if (!hashed) return c.json({ error: 'No such device' }, 404);
      const body: unknown = await c.req.json().catch(() => null);
      const { demos, owner } = (body ?? {}) as { demos?: unknown; owner?: unknown };
      if (typeof owner === 'boolean') {
        // Making another screen the presenter's too, or taking that back. Not your own: the
        // talk must never be left with nobody able to open this list.
        if (hashed === this.who(c)) return c.json({ error: 'Not on the screen you are using' }, 400);
        this.saved.owners = this.saved.owners.filter((h) => h !== hashed);
        if (owner) this.saved.owners.push(hashed);
      }
      if (typeof demos === 'boolean') {
        this.saved.allowed = this.saved.allowed.filter((h) => h !== hashed);
        if (demos) this.saved.allowed.push(hashed);
      }
      this.persist();
      return c.json({ ok: true });
    });

    return routes;
  }
}
