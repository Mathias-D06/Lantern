// Glowing point clouds shared by several styles: per-point colour, size, focus level and twinkle phase, sizes that
// shrink with distance, one draw call per cloud.
import * as THREE from "three";
import { POINT_FRAG } from "./three-style";

const VERT = /* glsl */ `
  attribute vec3 aColour;
  attribute float aSize;
  attribute float aLevel;
  attribute float aPhase;
  uniform float uTime;
  uniform float uTwinkle;
  uniform float uPixel;
  uniform float uScale;
  uniform float uMaxSize;
  varying vec3 vColour;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float lift = aLevel > 1.5 ? 1.5 : 1.0;
    gl_PointSize = clamp(aSize * lift * uPixel * uScale / -mv.z, 1.0, uMaxSize);
    float tw = 1.0 - uTwinkle * 0.3 * (0.5 + 0.5 * sin(uTime * 2.1 + aPhase));
    vColour = aColour * (aLevel > 1.5 ? 1.25 : 1.0);
    vAlpha = clamp(aLevel, 0.0, 1.0) * tw;
  }
`;

export interface Cloud {
  points: THREE.Points;
  colour: THREE.BufferAttribute;
  level: THREE.BufferAttribute;
  material: THREE.ShaderMaterial;
}

export function cloud(positions: Float32Array, sizes: Float32Array, opts: { scale?: number; soft?: number; maxSize?: number } = {}): Cloud {
  const n = positions.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const colour = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
  const level = new THREE.BufferAttribute(new Float32Array(n).fill(1), 1);
  g.setAttribute("aColour", colour);
  g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  g.setAttribute("aLevel", level);
  g.setAttribute("aPhase", new THREE.BufferAttribute(Float32Array.from({ length: n }, (_, i) => (i * 2.399) % 6.283), 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: POINT_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uTwinkle: { value: 1 },
      uPixel: { value: 1 },
      uScale: { value: opts.scale ?? 300 },
      uMaxSize: { value: opts.maxSize ?? 48 },
      uSoft: { value: opts.soft ?? 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  return { points, colour, level, material };
}

/** A seeded uniform random source and a normal sample, for procedural placement that's the same every run. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000);
  const normal = () => Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(6.2831853 * u());
  return { u, normal };
}
