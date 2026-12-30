/**
 * The stage and a notes window in the same browser, talking to each other directly.
 *
 * Everything normally goes by way of the server. When the server or the network has gone, that is
 * just when the presenter needs to switch to video, so for a talk with demo modes the two also use a
 * channel inside the browser. A command goes both ways under one id and the stage obeys the first to
 * arrive.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RemoteCommand, RemotePosition } from './link.ts';

type Message = { type: 'position'; position: RemotePosition } | { type: 'command'; command: RemoteCommand } | { type: 'ask' };

const PING_MS = 1500;
/** The stage is taken to have gone after this long without an answer. */
const GONE_MS = 5000;

function open(token: string): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`talk:stage:${token}`);
}

/** Lets each command through once, however many times it arrives. */
export function once(limit = 200): (command: RemoteCommand) => boolean {
  const seen = new Set<string>();
  return ({ id }) => {
    if (id === undefined) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    if (seen.size > limit) seen.delete(seen.values().next().value!);
    return true;
  };
}

/** The stage's end: answer whoever asks where the talk is, and pass on commands. */
export function answerLocally(token: string, { position, onCommand }: { position: () => RemotePosition; onCommand: (command: RemoteCommand) => void }): { report: () => void; stop: () => void } {
  const channel = open(token);
  const report = () => channel?.postMessage({ type: 'position', position: position() } satisfies Message);
  channel?.addEventListener('message', ({ data }: MessageEvent<Message>) => {
    if (data.type === 'command') onCommand(data.command);
    else if (data.type === 'ask') report();
  });
  return { report, stop: () => channel?.close() };
}

/** The notes window's end. `near` is true while a stage in this browser is answering. */
export function useLocalStage(token: string, enabled: boolean, onPosition: (position: RemotePosition) => void): { near: boolean; send: (command: RemoteCommand) => void } {
  const [near, setNear] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const latest = useRef(onPosition);
  latest.current = onPosition;

  useEffect(() => {
    if (!enabled) return;
    const opened = open(token);
    channel.current = opened;
    let answered = -Infinity;
    opened?.addEventListener('message', ({ data }: MessageEvent<Message>) => {
      if (data.type !== 'position') return;
      answered = performance.now();
      setNear(true);
      const { video } = data.position;
      latest.current(video ? { ...data.position, video: { ...video, heard: performance.now() } } : data.position);
    });
    const ask = () => {
      if (performance.now() - answered > GONE_MS) setNear(false);
      opened?.postMessage({ type: 'ask' } satisfies Message);
    };
    ask();
    const timer = window.setInterval(ask, PING_MS);
    return () => {
      window.clearInterval(timer);
      opened?.close();
      channel.current = null;
      setNear(false);
    };
  }, [token, enabled]);

  const send = useCallback((command: RemoteCommand) => channel.current?.postMessage({ type: 'command', command } satisfies Message), []);
  return { near, send };
}
