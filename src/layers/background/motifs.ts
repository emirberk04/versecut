// Motif objects (background layer 3, docs "Kavram sözlüğünden gelen sahne objeleri"): when the
// song has a motif concept (SongMood.motifs, most frequent first) that maps to an object, the
// scene's default motif objects are replaced by it — a starfield song about rain gets falling
// streaks, a gradient song about fire gets embers. Never two of the same kind: a motif whose
// kind equals the scene's own particle mode is skipped (rain-glass already rains).
import type { ParticleSpec, SceneDef, SceneVariation } from './scenes/types';

export const MOTIF_OBJECTS: Record<string, (v: SceneVariation) => ParticleSpec> = {
  fire: (v) => ({
    mode: 'dust', count: 420, size: [0.003, 0.008], opacity: 0.6, colors: ['accent', 'glow'], speed: 1.2 * v.speed, lift: 1,
  }),
  rain: (v) => ({
    mode: 'rain', count: 520, size: [0.0014, 0.0026], opacity: 0.16, colors: ['glow', 'text'], speed: v.speed, streak: 1,
  }),
  cold: (v) => ({
    mode: 'snow', count: 260, size: [0.003, 0.009], opacity: 0.45, colors: ['text', 'glow'], speed: v.speed,
  }),
  night: () => ({
    mode: 'twinkle', count: 120, size: [0.003, 0.008], opacity: 0.55, colors: ['text', 'glow'], speed: 1,
  }),
  sky: () => ({
    mode: 'twinkle', count: 140, size: [0.003, 0.009], opacity: 0.55, colors: ['text', 'glow'], speed: 1,
  }),
  light: (v) => ({
    mode: 'bokeh', count: 10, size: [0.08, 0.22], opacity: 0.07, colors: ['glow', 'accent'], speed: 0.6 * v.speed,
  }),
  heart: (v) => ({
    mode: 'bokeh', count: 8, size: [0.08, 0.2], opacity: 0.06, colors: ['hero', 'accent'], speed: 0.5 * v.speed,
  }),
  city: (v) => ({
    mode: 'bokeh', count: 12, size: [0.06, 0.16], opacity: 0.07, colors: ['accent', 'glow'], speed: 0.4 * v.speed,
  }),
};

/** dust with full lift is a different kind ("embers") */
const kindOf = (s: ParticleSpec) => (s.mode === 'dust' && (s.lift ?? 0) >= 0.9 ? 'embers' : s.mode);

/** The motif objects of a scene for a song: first mapped motif that is not the scene's own kind, else the default. */
export function motifSpec(scene: SceneDef, motifs: readonly string[], v: SceneVariation): { spec: ParticleSpec; concept: string | null } {
  const own = kindOf(scene.particles(v));
  for (const m of motifs) {
    const make = MOTIF_OBJECTS[m];
    if (!make) continue;
    const spec = make(v);
    if (kindOf(spec) === own) continue;
    return { spec, concept: m };
  }
  return { spec: scene.motifs(v), concept: null };
}
