// Band pilot — toon look: 3-tone cel ramp + coloured rim light + depth haze, and an
// inverted-hull ink outline of constant screen width. Plain ShaderMaterials (no scene lights),
// so the band's light is fully art-directed and cheap.
import { BackSide, Color, Mesh, ShaderMaterial, Vector3, type BufferGeometry, type Object3D } from 'three';

/** uniforms every band material shares (one object, updated once per frame) */
export const SHARED = {
  u_keyDir: { value: new Vector3(-0.45, 0.75, 0.5).normalize() },
  u_rimDir: { value: new Vector3(0.3, 0.4, -0.85).normalize() },
  u_rimColor: { value: new Color(1, 0.6, 0.4) },
  u_rimStrength: { value: 0.8 },
  u_shadowTint: { value: new Color(0.12, 0.1, 0.2) },
  u_hazeColor: { value: new Color(0.05, 0.05, 0.08) },
  /** haze: mix towards u_hazeColor from u_haze.x to u_haze.y metres from the camera */
  u_haze: { value: new Vector3(7, 22, 0.55) },
  u_exposure: { value: 1 },
  u_ink: { value: new Color(0.02, 0.02, 0.03) },
};

const toonVertex = /* glsl */ `
varying vec3 v_n;
varying vec3 v_wp;
varying float v_depth;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  v_wp = wp.xyz;
  v_n = normalize(mat3(modelMatrix) * normal);
  vec4 mv = viewMatrix * wp;
  v_depth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const toonFragment = /* glsl */ `
uniform vec3 u_color;
uniform float u_emissive;
uniform vec3 u_keyDir;
uniform vec3 u_rimDir;
uniform vec3 u_rimColor;
uniform float u_rimStrength;
uniform vec3 u_shadowTint;
uniform vec3 u_hazeColor;
uniform vec3 u_haze;
uniform float u_exposure;
varying vec3 v_n;
varying vec3 v_wp;
varying float v_depth;
void main() {
  vec3 n = normalize(v_n);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - v_wp);
  float ndl = dot(n, u_keyDir);
  // 3-tone ramp with a narrow soft step (anti-aliased, not a blur)
  float w = fwidth(ndl) * 1.2 + 0.01;
  float t1 = smoothstep(-0.08 - w, -0.08 + w, ndl);
  float t2 = smoothstep(0.55 - w, 0.55 + w, ndl);
  vec3 shadow = u_color * mix(vec3(0.42), u_shadowTint * 2.2, 0.35);
  vec3 mid = u_color * 0.78;
  vec3 col = mix(shadow, mid, t1);
  col = mix(col, u_color * 1.05, t2);
  // rim: a hard band of the stage light colour on the silhouette edge facing the back light
  float fres = 1.0 - max(dot(n, v), 0.0);
  float rimFacing = smoothstep(-0.2, 0.4, dot(n, u_rimDir));
  float rw = fwidth(fres) + 0.02;
  float rim = smoothstep(0.62 - rw, 0.62 + rw, fres) * rimFacing;
  col += u_rimColor * rim * u_rimStrength;
  col += u_color * u_emissive;
  col *= u_exposure;
  float h = smoothstep(u_haze.x, u_haze.y, v_depth) * u_haze.z;
  col = mix(col, u_hazeColor, h);
  gl_FragColor = vec4(col, 1.0);
}
`;

const outlineVertex = /* glsl */ `
uniform float u_width;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  // constant screen width: push along the view-space normal, scaled by depth
  mv.xyz += n * u_width * (-mv.z) * 0.0016;
  gl_Position = projectionMatrix * mv;
}
`;

const outlineFragment = /* glsl */ `
uniform vec3 u_ink;
uniform float u_exposure;
void main() { gl_FragColor = vec4(u_ink, 1.0); }
`;

export function toonMaterial(color: Color, emissive = 0): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: toonVertex,
    fragmentShader: toonFragment,
    uniforms: { ...SHARED, u_color: { value: color }, u_emissive: { value: emissive } },
  });
}

const outlineMats = new Map<number, ShaderMaterial>();

export function outlineMaterial(width = 1): ShaderMaterial {
  let m = outlineMats.get(width);
  if (!m) {
    m = new ShaderMaterial({
      vertexShader: outlineVertex,
      fragmentShader: outlineFragment,
      uniforms: { u_ink: SHARED.u_ink, u_exposure: SHARED.u_exposure, u_width: { value: width } },
      side: BackSide,
    });
    outlineMats.set(width, m);
  }
  return m;
}

/** A toon mesh with its ink outline (an inverted hull child sharing the geometry). */
export function inked(geo: BufferGeometry, color: Color, opts: { outline?: number; emissive?: number } = {}): Mesh {
  const m = new Mesh(geo, toonMaterial(color, opts.emissive ?? 0));
  const w = opts.outline ?? 1;
  if (w > 0) {
    const o = new Mesh(geo, outlineMaterial(w));
    o.name = 'outline';
    m.add(o);
  }
  return m;
}

export function disposeTree(root: Object3D): void {
  const geos = new Set<BufferGeometry>();
  const mats = new Set<ShaderMaterial>();
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) geos.add(m.geometry);
    if (m.material && !Array.isArray(m.material)) mats.add(m.material as ShaderMaterial);
  });
  for (const g of geos) g.dispose();
  for (const m of mats) if (![...outlineMats.values()].includes(m)) m.dispose();
}

export function disposeOutlines(): void {
  for (const m of outlineMats.values()) m.dispose();
  outlineMats.clear();
}
