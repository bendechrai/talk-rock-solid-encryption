/**
 * Every drawing is a standalone SVG file, so it can be opened and edited in any vector tool, and
 * is inlined at build time: the stage needs drawings in the DOM to animate their parts.
 *
 * The engine ships the shared cast and props in ./svg. A talk adds its own drawings with
 * `addArt(import.meta.glob('./svg/*.svg', { query: '?raw', import: 'default', eager: true }))`;
 * a talk's drawing with the same name as one of the engine's replaces it for that talk.
 */
export interface Asset {
  width: number;
  height: number;
  /** A root-level fill, if the file declares one (drawings that take a tint use `currentColor`). */
  fill?: string;
  markup: string;
}

function parse(path: string, raw: string): Asset {
  const open = raw.match(/<svg\b([^>]*)>/);
  const viewBox = open?.[1].match(/viewBox="([^"]+)"/)?.[1].trim().split(/\s+/).map(Number);
  if (!open || !viewBox || viewBox.length !== 4) throw new Error(`${path} needs an <svg> root with a viewBox`);
  return {
    width: viewBox[2],
    height: viewBox[3],
    fill: open[1].match(/\sfill="([^"]+)"/)?.[1],
    markup: raw.slice(raw.indexOf('>', open.index) + 1, raw.lastIndexOf('</svg>')),
  };
}

const assets: Record<string, Asset> = {};

/** Add drawings, keyed by file name without `.svg`. Later additions replace earlier ones. */
export function addArt(files: Record<string, string>): void {
  for (const [path, raw] of Object.entries(files)) {
    assets[path.replace(/^.*\/([^/]+)\.svg$/, '$1')] = parse(path, raw);
  }
}

addArt(import.meta.glob<string>('./svg/*.svg', { query: '?raw', import: 'default', eager: true }));

export function asset(name: string): Asset {
  const found = assets[name];
  if (!found) throw new Error(`No drawing named "${name}": add it to the talk's art/svg folder and pass that folder to addArt()`);
  return found;
}

/** The names of every drawing available, the engine's and the talk's. */
export function artNames(): string[] {
  return Object.keys(assets).sort();
}
