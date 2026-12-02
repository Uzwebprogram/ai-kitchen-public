import { ic } from '../prototype/engine.generated.js';

/** Prototype line icon (24×24 stroke). */
export function Icon({ name, size = 18, stroke }: { name: string; size?: number; stroke?: number }) {
  return <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: ic(name, size, stroke) }} />;
}
