// Worker: the correlations of the automatic lyric sync (lag.ts), off the main thread.
// Protocol and logic: lagProtocol.ts.
import { createLagHandler, type LagReply, type LagRequest } from './lagProtocol';

const scope = self as unknown as { postMessage(m: LagReply): void; onmessage: ((e: MessageEvent<LagRequest>) => void) | null };
const handle = createLagHandler((reply) => scope.postMessage(reply), () => performance.now());
scope.onmessage = (e) => handle(e.data);
