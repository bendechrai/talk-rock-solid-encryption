/**
 * This browser, as the server knows it. Every copy of the talk registers as it loads, before it
 * draws anything: the first stage to do so becomes the presenter's device, and only the
 * presenter's devices, and those the presenter lets in, may use the demos. See
 * `server/src/devices.ts`.
 */
import { useEffect, useState } from 'react';

export type Kind = 'stage' | 'presenter' | 'audience';

export interface Device {
  /** True on the presenter's own devices. */
  owner: boolean;
  /** True when this browser may use the demos. */
  demos: boolean;
  /** True when visitors may read the whole deck while no stage is open. */
  browse: boolean;
}

export interface ListedDevice extends Device {
  id: string;
  kind: Kind;
  label: string;
  connected: string[];
  you: boolean;
}

const KEY = 'stage-key';
// If the server cannot be asked, show the demos and let them say what is wrong.
let known: Device = { owner: false, demos: true, browse: false };

async function send<T>(path: string, body?: unknown): Promise<T | null> {
  try {
    const response = await fetch(`/api/device${path}`, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Register this browser. Call once, as the page loads. */
export async function registerDevice(kind: Kind): Promise<void> {
  known = (await send<Device>('', { kind })) ?? known;

  // Opened with the stage key in the address: make this a presenter's device, and take the key
  // back out of the address bar.
  const url = new URL(window.location.href);
  const key = url.searchParams.get(KEY);
  if (key === null) return;
  known = (await send<Device>('/claim', { key })) ?? known;
  url.searchParams.delete(KEY);
  window.history.replaceState(null, '', url);
}

/** What this browser may do, kept up to date: the presenter can change it at any time. */
export function useDevice(): Device {
  const [device, setDevice] = useState(known);
  useEffect(() => {
    const check = async () => {
      const latest = await send<Device>('');
      if (!latest) return;
      known = latest;
      setDevice((current) => (current.owner === latest.owner && current.demos === latest.demos && current.browse === latest.browse ? current : latest));
    };
    const timer = window.setInterval(check, 4000);
    return () => window.clearInterval(timer);
  }, []);
  return device;
}

/** Give the stage key, to make this browser the presenter's and the only one. Returns what went wrong, if anything. */
export async function takeOver(key: string): Promise<string | null> {
  try {
    const response = await fetch('/api/device/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, takeover: true }),
    });
    if (response.ok) return null;
    return response.status === 429 ? 'Too many tries. Wait a minute.' : 'That is not the key.';
  } catch {
    return 'Could not reach the server.';
  }
}

export const devices = {
  list: () => send<{ open: boolean; browse: boolean; devices: ListedDevice[] }>('/all'),
  browse: (browse: boolean) => send('/all/browse', { browse }),
  allow: (id: string, demos: boolean) => send('/all/' + id, { demos }),
  present: (id: string, owner: boolean) => send('/all/' + id, { owner }),
  open: (open: boolean) => send('/all/open', { open }),
};
