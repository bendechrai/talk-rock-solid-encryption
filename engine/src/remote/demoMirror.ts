/**
 * Showing the audience a live demo without giving them one.
 *
 * A follower's device cannot run the demo: it has none of the keys the phones decrypt with, and a
 * room full of copies would all be polling, and could all write into, the one chat on stage. So
 * the stage sends what the demo looks like, as markup, whenever it changes, and a follower draws
 * that with the same styles. Nothing in it is wired up, and the follower's device never talks to
 * the demo's API.
 */
import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import { sendDemo } from './link.ts';

/** How often the stage will send, at most. Typing shows up within about this long. */
const EVERY_MS = 400;

/** The demo as it stands: what is typed into each field, and how far each panel is scrolled. */
function picture(demo: Element): string {
  const copy = demo.cloneNode(true) as Element;
  const real = demo.querySelectorAll('*');
  const copied = copy.querySelectorAll('*');
  real.forEach((element, index) => {
    const twin = copied[index];
    if (element instanceof HTMLInputElement) {
      if (element.type === 'checkbox' || element.type === 'radio') twin.toggleAttribute('checked', element.checked);
      else twin.setAttribute('value', element.value);
    } else if (element instanceof HTMLTextAreaElement) twin.textContent = element.value;
    else if (element instanceof HTMLSelectElement) {
      twin.querySelectorAll('option').forEach((option, i) => option.toggleAttribute('selected', i === element.selectedIndex));
    }
    if (element.scrollTop > 0) twin.setAttribute('data-scroll', String(Math.round(element.scrollTop)));
  });
  // A follower must never load the stage's pages itself: an embedded browser goes as a placeholder.
  copy.querySelectorAll('iframe').forEach((frame) => {
    const placeholder = document.createElement('div');
    placeholder.className = 'mirror-frame';
    placeholder.textContent = 'On the big screen';
    frame.replaceWith(placeholder);
  });
  return copy.outerHTML;
}

/** On the stage: while a demo is showing, send the audience what it looks like whenever that changes. */
export function useDemoBroadcast(stage: RefObject<HTMLElement | null>, token: string | null, scene: string, enabled: boolean): void {
  const active = enabled && token !== null && scene.startsWith('demo-');
  useEffect(() => {
    const element = stage.current;
    if (!active || !element || token === null) return;
    let last = '';
    let timer: number | undefined;
    const send = () => {
      timer = undefined;
      const demo = element.querySelector('.demo');
      if (!demo) return;
      const html = picture(demo);
      if (html === last) return;
      last = html;
      sendDemo(token, scene, html);
    };
    const soon = () => { timer ??= window.setTimeout(send, EVERY_MS); };
    const observer = new MutationObserver(soon);
    observer.observe(element, { subtree: true, childList: true, attributes: true, characterData: true });
    // Typing and scrolling change no markup, so they are listened for.
    element.addEventListener('input', soon, true);
    element.addEventListener('scroll', soon, true);
    soon();
    return () => {
      observer.disconnect();
      element.removeEventListener('input', soon, true);
      element.removeEventListener('scroll', soon, true);
      window.clearTimeout(timer);
    };
  }, [stage, token, scene, active]);
}

// ---- On a follower's device ----

const pictures = new Map<string, string>();
const watchers = new Set<() => void>();

/**
 * Keep only what is there to be looked at. The markup comes from the presenter's own stage, by a
 * token only the presenter's devices hold; this is so that even then nothing in it can run.
 */
function inert(html: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parsed.querySelectorAll('script, iframe, object, embed, link, style, meta, base').forEach((element) => element.remove());
  parsed.querySelectorAll('*').forEach((element) => {
    for (const { name, value } of [...element.attributes]) {
      if (name.startsWith('on') || ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action' || name === 'formaction') && !value.startsWith('#'))) element.removeAttribute(name);
    }
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) element.setAttribute('readonly', '');
    if (element instanceof HTMLButtonElement || element instanceof HTMLSelectElement) element.setAttribute('tabindex', '-1');
  });
  return parsed.body.innerHTML;
}

/** A follower's copy of the talk hands over each picture as it arrives. */
export function showDemo(scene: string, html: string): void {
  pictures.set(scene, inert(html));
  for (const watcher of watchers) watcher();
}

/** The latest picture of a demo, or undefined if the stage has not sent one. */
export function useDemoPicture(scene: string): string | undefined {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => { watchers.delete(watcher); };
    },
    () => pictures.get(scene),
  );
}
