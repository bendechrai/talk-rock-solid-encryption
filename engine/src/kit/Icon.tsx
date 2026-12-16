import { asset } from './art.ts';
import { Art } from './actors.tsx';

/** One of the drawings as an HTML element, sized for use beside text. `tint` sets its main colour. */
export function Icon({ name, size, tint }: { name: string; size: number; tint?: string }) {
  const { width, height } = asset(name);
  return (
    <svg className="icon" width={size} height={(size * height) / width} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <Art name={name} tint={tint} />
    </svg>
  );
}
