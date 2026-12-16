/**
 * The engine's default colours and text sizes, the same as the defaults in base.css. Drawings and
 * actors use these unless a talk passes its own tint.
 */
export const palette = {
  backdrop: '#05080F',
  ground: '#0B1220',
  panel: '#121B2E',
  panelRaised: '#18233C',
  line: '#1E2A44',
  text: '#E8EEF9',
  muted: '#93A1BA',
  paper: '#F2F4F8',
  ink: '#0B1220',
  cipher: '#4ADE80',
  cipherGround: '#0E2A1E',
} as const;

/**
 * Text sizes in stage pixels. The stage is 1080 pixels tall, and someone at the back of a room
 * sits about six to eight screen-heights away, so anything the audience has to read needs to be
 * at least `min`. `texture` is for things that only have to look like text, such as ciphertext;
 * mark them `data-texture` so the legibility audit lets them through.
 */
export const TYPE = {
  heading: 104,
  title: 76,
  body: 48,
  label: 44,
  code: 40,
  min: 40,
  texture: 28,
} as const;
