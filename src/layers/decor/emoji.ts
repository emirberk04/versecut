// Noto Animated Emoji (CC BY 4.0, public/emoji/noto/ATTRIBUTION.md) for the decor layer.
// The Lottie JSON is bundled with the app and loaded from the app's own origin (no runtime
// network to the outside). A LottiePlayer renders one emoji into its own canvas, which backs a
// three.js CanvasTexture; frames are chosen from the SONG time (goToAndStop), so the animation
// is seek-safe, and a new frame is drawn only when the stepped frame index changes — never
// while the item is hidden.
import lottie from 'lottie-web/build/player/lottie_light_canvas';
import type { AnimationItem } from 'lottie-web';
import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three';

type LottieJson = { fr: number; ip: number; op: number; w: number; h: number };

export function emojiUrl(codepoint: string): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base}emoji/noto/${codepoint}.json`;
}

export class LottiePlayer {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  private readonly anim: AnimationItem;
  private readonly frames: number;
  private readonly fr: number;
  private last = -1;

  constructor(json: LottieJson, size: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    const context = this.canvas.getContext('2d')!;
    this.anim = lottie.loadAnimation({
      renderer: 'canvas', loop: false, autoplay: false,
      // lottie annotates the data while loading: every player gets its own copy
      animationData: structuredClone(json),
      rendererSettings: { context, clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' },
    } as Parameters<typeof lottie.loadAnimation>[0]);
    this.frames = Math.max(1, json.op - json.ip);
    this.fr = json.fr || 60;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.premultiplyAlpha = true;
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
  }

  /** Render the frame `sec` seconds into the (looping) animation, stepped at `fps`. */
  renderAt(sec: number, fps = 24): void {
    const stepped = Math.floor(Math.max(0, sec) * fps) / fps;
    const f = Math.floor(stepped * this.fr) % this.frames;
    if (f === this.last) return;
    this.last = f;
    this.anim.goToAndStop(f, true);
    this.texture.needsUpdate = true;
  }

  /** Render one fixed frame (fraction 0..1 of the animation). */
  renderFraction(t: number): void {
    const f = Math.min(this.frames - 1, Math.floor(t * this.frames));
    this.last = f;
    this.anim.goToAndStop(f, true);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.anim.destroy();
    this.texture.dispose();
  }
}

/** Per-song cache of the Lottie documents (JSON only; players are owned by the items). */
export class EmojiLibrary {
  private json = new Map<string, LottieJson | null>();
  private pending = new Map<string, Promise<void>>();
  private generation = 0;

  /** Start loading (idempotent). */
  preload(codepoint: string): void {
    if (this.json.has(codepoint) || this.pending.has(codepoint)) return;
    const gen = this.generation;
    const p = fetch(emojiUrl(codepoint))
      .then((r) => (r.ok ? r.json() : null))
      .then((j: LottieJson | null) => {
        if (gen !== this.generation) return;
        this.json.set(codepoint, j && typeof j.fr === 'number' ? j : null);
      })
      .catch(() => { if (gen === this.generation) this.json.set(codepoint, null); })
      .finally(() => this.pending.delete(codepoint));
    this.pending.set(codepoint, p);
  }

  /** The document when loaded, undefined while loading, null when it failed. */
  get(codepoint: string): LottieJson | null | undefined {
    const j = this.json.get(codepoint);
    if (j === undefined) this.preload(codepoint);
    return j;
  }

  clear(): void {
    this.generation++;
    this.json.clear();
    this.pending.clear();
  }
}
