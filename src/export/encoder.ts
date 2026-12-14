// Clip export (package 10): H.264 through the platform's own encoder (WebCodecs VideoEncoder =
// VideoToolbox in WKWebView). Frames are read straight from a canvas on the GPU side; only the
// compressed access units (AVCC) leave the page, for native/clip_writer.m to put in the file.
import { CLIP, clipBitrate, clipCodec, type ClipFps, type OutputSize } from './spec';

interface Chunk { ptsUs: number; key: boolean; data: Uint8Array }

export interface EncodedVideo {
  chunks: Chunk[];
  /** AVCDecoderConfigurationRecord */
  avcc: Uint8Array;
  fullRange: boolean;
  bytes: number;
}

// minimal WebCodecs surface (lib.dom of this TypeScript may not carry it for every target)
interface VEncoder {
  readonly encodeQueueSize: number;
  readonly state: string;
  configure(config: Record<string, unknown>): void;
  encode(frame: unknown, opts?: { keyFrame?: boolean }): void;
  flush(): Promise<void>;
  close(): void;
}
interface VChunk { timestamp: number; type: string; byteLength: number; copyTo(dest: Uint8Array): void }
interface VMeta { decoderConfig?: { description?: ArrayBuffer | ArrayBufferView; colorSpace?: { fullRange?: boolean | null } | null } }
type VEncoderCtor = { new(init: { output(chunk: VChunk, meta?: VMeta): void; error(e: unknown): void }): VEncoder; isConfigSupported(config: Record<string, unknown>): Promise<{ supported?: boolean }> };
type VFrameCtor = new (source: CanvasImageSource, init: { timestamp: number; duration?: number }) => { close(): void };

const g = globalThis as unknown as { VideoEncoder?: VEncoderCtor; VideoFrame?: VFrameCtor };

export function encoderAvailable(): boolean {
  return typeof g.VideoEncoder === 'function' && typeof g.VideoFrame === 'function';
}

export class ClipEncoder {
  private enc: VEncoder;
  private chunks: Chunk[] = [];
  private avcc: Uint8Array | null = null;
  private fullRange = false;
  private bytes = 0;
  private failure: string | null = null;
  private readonly fps: ClipFps;
  private readonly keyEvery: number;

  private constructor(enc: VEncoder, fps: ClipFps) {
    this.enc = enc;
    this.fps = fps;
    this.keyEvery = Math.round(CLIP.keyEverySec * fps);
  }

  static async create(size: OutputSize, fps: ClipFps): Promise<ClipEncoder> {
    const VE = g.VideoEncoder;
    if (!VE || !g.VideoFrame) throw new Error('no-encoder');
    const config = {
      codec: clipCodec(size, fps), width: size.width, height: size.height, framerate: fps,
      bitrate: clipBitrate(size, fps), bitrateMode: 'variable', latencyMode: 'quality', avc: { format: 'avc' },
    };
    const ok = await VE.isConfigSupported(config).catch(() => ({ supported: false }));
    if (!ok.supported) throw new Error('no-encoder');
    let self: ClipEncoder | null = null;
    const enc = new VE({
      output: (chunk, meta) => self?.onChunk(chunk, meta),
      error: (e) => { if (self) self.failure = String((e as Error)?.message ?? e); },
    });
    enc.configure(config);
    self = new ClipEncoder(enc, fps);
    return self;
  }

  private onChunk(chunk: VChunk, meta?: VMeta): void {
    const d = meta?.decoderConfig?.description;
    if (d && !this.avcc) {
      this.avcc = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
      this.fullRange = !!meta?.decoderConfig?.colorSpace?.fullRange;
    }
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.bytes += data.byteLength;
    this.chunks.push({ ptsUs: chunk.timestamp, key: chunk.type === 'key', data });
  }

  /** frames handed in but not yet out of the encoder */
  get backlog(): number { return this.enc.encodeQueueSize; }
  get error(): string | null { return this.failure; }

  /** Encode what `source` shows now as frame `index` of the clip. */
  encode(source: CanvasImageSource, index: number): void {
    const frame = new g.VideoFrame!(source, { timestamp: Math.round((index * 1e6) / this.fps), duration: Math.round(1e6 / this.fps) });
    try { this.enc.encode(frame, { keyFrame: index % this.keyEvery === 0 }); } finally { frame.close(); }
  }

  async finish(): Promise<EncodedVideo> {
    await this.enc.flush();
    this.enc.close();
    if (this.failure) throw new Error(`encoder: ${this.failure}`);
    if (!this.avcc || !this.chunks.length) throw new Error('encoder produced no frames');
    return { chunks: this.chunks, avcc: this.avcc, fullRange: this.fullRange, bytes: this.bytes };
  }

  abort(): void {
    try { if (this.enc.state !== 'closed') this.enc.close(); } catch { /* already closed */ }
    this.chunks = [];
  }
}

/** Bodies for `clip_video`: repeated [i64 pts_us][u8 key][u32 len][bytes], little endian, ≤ `maxBytes` each. */
export function packChunks(chunks: { ptsUs: number; key: boolean; data: Uint8Array }[], maxBytes = 4 << 20): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < chunks.length) {
    let size = 0;
    let j = i;
    while (j < chunks.length && (j === i || size + 13 + chunks[j].data.byteLength <= maxBytes)) { size += 13 + chunks[j].data.byteLength; j++; }
    const body = new Uint8Array(size);
    const view = new DataView(body.buffer);
    let at = 0;
    for (let k = i; k < j; k++) {
      const c = chunks[k];
      view.setBigInt64(at, BigInt(Math.round(c.ptsUs)), true);
      view.setUint8(at + 8, c.key ? 1 : 0);
      view.setUint32(at + 9, c.data.byteLength, true);
      body.set(c.data, at + 13);
      at += 13 + c.data.byteLength;
    }
    out.push(body);
    i = j;
  }
  return out;
}
