// Stage 6 bug fix: a paused seek (or seeking while paused in Apple Music) must settle the camera
// on what frame N frames — even when the text layer publishes the word boxes a frame after the
// jump, and although frame.dt stays 0 while paused.
import { PerspectiveCamera, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import type { CameraCueState, DirectorFrame } from '../../core/types';
import { getFocusRegistry, type WordFocus } from '../shared/focus';
import type { LayerContext } from '../types';
import { CameraLayer, SNAP_RETRY_FRAMES } from './CameraLayer';

const word = (over: Partial<WordFocus> = {}): WordFocus => ({
  x: 600, y: 200, z: 0, width: 300, height: 120, capHeight: 80, rotX: 0, rotY: 0, rotZ: 0,
  lineIndex: 0, wordIndex: 0, text: 'nobody', isHero: false, visible: true, letters: [], ...over,
});

const track: CameraCueState = {
  id: 'track', start: 9, duration: 4, progress: 0.25, intensity: 0.7, sign: 1, seed: 3, big: false,
  focus: { mode: 'word', lineIndex: 0, wordIndex: 0, since: 9.5, prevWordIndex: -1 },
};

function frame(over: Partial<DirectorFrame> = {}): DirectorFrame {
  return {
    time: 10, dt: 0, playing: false, jumped: false,
    beat: { bpm: 120, beatSec: 0.5, confidence: 1, locked: true, phase: 0, index: 20, pulse: 0 },
    audio: null, section: 'verse', activeLineIndex: 0, lines: [], upcoming: null, breath: false,
    trauma: 0, shake: { x: 0, y: 0, rot: 0 }, flash: 0,
    bigMove: { remaining: 1, owner: null, cooldownUntil: 0 }, camera: [track], mood: null, ...over,
  };
}

function setup() {
  let wall = 100;
  const layer = new CameraLayer(() => wall);
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 16 / 9, 10, 10000);
  const ctx: LayerContext = {
    scene, camera, renderer: null as never,
    viewport: { width: 1778, height: 1000, aspect: 16 / 9, pxWidth: 1600, pxHeight: 900, pixelRatio: 1 },
  };
  layer.init(ctx);
  layer.onTrackChange({ title: 't', artist: 'a', album: '', seed: 7, artworkDataUrl: null });
  const reg = getFocusRegistry(scene);
  const publish = (w: WordFocus | null) => {
    reg.beginFrame();
    if (w) reg.publishLine({ lineIndex: 0, time: 10, onScreen: true, words: [w] });
    reg.endFrame();
  };
  return { layer, camera, publish, tick: (s: number) => { wall += s; } };
}

describe('camera: paused seek settles on frame N', () => {
  it('boxes published one frame after the jump: the paused camera still lands on the word', () => {
    const { layer, camera, publish, tick } = setup();
    publish(null); // text layer has not laid the line out yet
    layer.update(frame({ jumped: true }));
    publish(word());
    tick(1 / 60);
    layer.update(frame());
    expect(camera.position.x).toBeGreaterThan(560);
    expect(camera.position.x).toBeLessThan(640);
    expect(camera.position.y).toBeGreaterThan(160);
    // closer than the rest distance (the word is framed, not the whole stage)
    expect(camera.position.z).toBeLessThan(1373);
  });

  it('pausing mid-follow: the springs settle in wall-clock time (no frozen, blurred half-move)', () => {
    const { layer, camera, publish, tick } = setup();
    publish(word({ x: -500 }));
    layer.update(frame({ playing: true, jumped: true }));
    // the word moves on (next target), then the song is paused right away
    publish(word({ x: 500 }));
    layer.update(frame({ playing: true, dt: 1 / 60, time: 10 + 1 / 60 }));
    const mid = camera.position.x;
    expect(mid).toBeLessThan(0); // still on its way
    for (let i = 0; i < 120; i++) {
      tick(1 / 60);
      publish(word({ x: 500 }));
      layer.update(frame({ dt: 0, time: 10 + 1 / 60 }));
    }
    expect(Math.abs(camera.position.x - 500)).toBeLessThan(25);
  });

  it('gives up snapping after SNAP_RETRY_FRAMES when nothing ever resolves (no endless snapping)', () => {
    const { layer, publish } = setup();
    publish(null);
    layer.update(frame({ jumped: true }));
    for (let i = 0; i < SNAP_RETRY_FRAMES + 2; i++) layer.update(frame());
    expect((layer as unknown as { snapPending: number }).snapPending).toBe(0);
  });

  it('frame N is the same whether reached by playing or by a paused seek', () => {
    const a = setup();
    a.publish(word());
    a.layer.update(frame({ jumped: true }));
    const b = setup();
    b.publish(null);
    b.layer.update(frame({ jumped: true }));
    b.publish(word());
    b.layer.update(frame());
    expect(b.camera.position.x).toBeCloseTo(a.camera.position.x, 3);
    expect(b.camera.position.z).toBeCloseTo(a.camera.position.z, 3);
  });
});
