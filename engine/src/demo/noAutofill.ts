/**
 * Keep password managers out of the live demos.
 *
 * The demos are full of fields (a chat composer, a sign-in page, the server inspector's tools), and
 * a password manager that offers to fill one puts its own pop-up on the projector. 1Password skips
 * any field marked `data-1p-ignore`, and every field on a page whose `<body>` carries it
 * (https://developer.1password.com/docs/web/compatible-website-design/). Its documentation gives
 * no weight to `autocomplete="off"`, but the browser's own suggestions do follow it, so a field
 * that has not chosen an `autocomplete` value of its own is given `off` as well.
 *
 * `keepPasswordManagersOut` marks every field under a demo as it appears, including the page inside
 * a demo's `<iframe>` when that page comes from the talk's own origin. A page from another origin
 * cannot be reached from here: it has to carry `data-1p-ignore` itself.
 */

const FIELDS = 'input, textarea, select';
const IGNORE = 'data-1p-ignore';

function markField(field: Element): void {
  if (!field.hasAttribute(IGNORE)) field.setAttribute(IGNORE, '');
  if (!field.hasAttribute('autocomplete')) field.setAttribute('autocomplete', 'off');
}

// A frame's page has its own Element and HTMLIFrameElement, so `instanceof` against this
// window's classes is false there. Go by node type and name instead.
const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE;
const isFrame = (node: Node): node is HTMLIFrameElement => node.nodeName === 'IFRAME';
const canQuery = (node: Node): node is Element | Document => isElement(node) || node.nodeType === Node.DOCUMENT_NODE;

/** Mark the fields in `node`, and `node` itself if it is one. */
function markFields(node: Node): void {
  if (isElement(node) && node.matches(FIELDS)) markField(node);
  if (canQuery(node)) node.querySelectorAll(FIELDS).forEach(markField);
}

/** The document inside a frame, or null when it belongs to another origin. */
function frameDocument(frame: HTMLIFrameElement): Document | null {
  try {
    return frame.contentDocument;
  } catch {
    return null;
  }
}

/** Mark everything under `root` now and as it changes. Returns a function that stops watching. */
export function keepPasswordManagersOut(root: Element | Document): () => void {
  const stops: (() => void)[] = [];
  const frames = new WeakSet<HTMLIFrameElement>();

  const watchFrame = (frame: HTMLIFrameElement) => {
    if (frames.has(frame)) return;
    frames.add(frame);
    let stopInside: (() => void) | undefined;
    // Each page the frame loads is a new document, so mark each one.
    const onLoad = () => {
      stopInside?.();
      stopInside = undefined;
      const inside = frameDocument(frame);
      if (!inside?.documentElement) return;
      inside.body?.setAttribute(IGNORE, '');
      stopInside = keepPasswordManagersOut(inside);
    };
    frame.addEventListener('load', onLoad);
    if (frameDocument(frame)?.readyState === 'complete') onLoad();
    stops.push(() => {
      frame.removeEventListener('load', onLoad);
      stopInside?.();
    });
  };

  const visit = (node: Node) => {
    markFields(node);
    if (isFrame(node)) watchFrame(node);
    if (canQuery(node)) node.querySelectorAll('iframe').forEach(watchFrame);
  };

  visit(root);
  const observer = new MutationObserver((changes) => {
    for (const change of changes) change.addedNodes.forEach(visit);
  });
  observer.observe(root, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    stops.forEach((stop) => stop());
  };
}
