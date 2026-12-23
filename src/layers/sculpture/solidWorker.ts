// Worker: models an object off the main thread (50–400 ms of plain arithmetic).
import { buildSolid, type Solid } from './solid';
import type { ModelId } from './models';

const scope = self as unknown as { postMessage(m: { id: ModelId; solid: Solid }, t: Transferable[]): void; onmessage: ((e: MessageEvent<ModelId>) => void) | null };
scope.onmessage = (e) => {
  const solid = buildSolid(e.data);
  scope.postMessage({ id: e.data, solid }, [solid.position.buffer, solid.normal.buffer, solid.extra.buffer, solid.index.buffer]);
};
