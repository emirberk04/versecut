import { createAlignHandler, type AlignReply, type AlignRequest } from './session';

const scope = self as unknown as { postMessage(m: AlignReply): void; onmessage: ((e: MessageEvent<AlignRequest>) => void) | null };
const handle = createAlignHandler((r) => scope.postMessage(r), () => performance.now());
scope.onmessage = (e) => handle(e.data);
