// WebGLRenderer, as the app draws today: particles simulated in float textures, and hand-written passes that do the
// same work as the nodes in tsl.js (temporal resolve; near and far fields, 64 + 16 taps each; filmic output).
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { BOKEH, FOCUS, PROFILE, RANGE, cameraAt, places } from "./scene.js";

const V = `out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const raw = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: V, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
const HASH = `float h1(uint s){ uint x = s * 747796405u + 2891336453u; uint w = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return float((w >> 22u) ^ w) / 4294967296.; }`;

export async function make({ count, w, h }) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  const gl = renderer.getContext();
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050813);
  const camera = new THREE.PerspectiveCamera(50, w / h, 0.5, 500);
  scene.add(new THREE.HemisphereLight(0x8899ff, 0x221100, 0.5));
  const lamp = new THREE.PointLight(0xffaa55, 4000);
  lamp.position.set(0, 20, 0);
  scene.add(lamp);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.4 }));
  const geo = new THREE.LatheGeometry(PROFILE.map(([x, y]) => new THREE.Vector2(x, y)), 48);
  const lanterns = new THREE.InstancedMesh(geo, new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, roughness: 0.8, emissive: 0x552200, sheen: 1 }), 300);
  const m = new THREE.Matrix4();
  places().forEach(([x, y, z, s, hue], i) => {
    lanterns.setMatrixAt(i, m.makeScale(s, s, s).setPosition(x, y, z));
    lanterns.setColorAt(i, new THREE.Color().setHSL(hue, 0.6, 0.6));
  });
  scene.add(floor, lanterns);

  const side = Math.ceil(Math.sqrt(count));
  const float2 = () => new THREE.WebGLRenderTarget(side, side, { count: 2, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  let a = float2(), b = float2();
  const HOME = `${HASH} vec3 home(){ uint i = uint(gl_FragCoord.y) * ${side}u + uint(gl_FragCoord.x); return vec3((h1(i) - .5) * 120., h1(i + ${count}u) * 40., (h1(i + ${count * 2}u) - .5) * 120.); }`;
  const init = raw(`layout(location=0) out vec4 oP; layout(location=1) out vec4 oV; ${HOME} void main(){ oP = vec4(home(), 1.); oV = vec4(0.); }`, {});
  const step = raw(`layout(location=0) out vec4 oP; layout(location=1) out vec4 oV; uniform sampler2D tP, tV; uniform float uT, uDt; ${HOME}
    void main(){ ivec2 c = ivec2(gl_FragCoord.xy); vec3 p = texelFetch(tP, c, 0).xyz, v = texelFetch(tV, c, 0).xyz, f = vec3(0.);
      for (int o = 0; o < 3; o++) { float k = .06 * exp2(float(o)), a = 6. / exp2(float(o)); vec3 q = p * k + vec3(uT * .3, float(o), uT * .2);
        f += vec3(sin(q.y) - cos(q.z), sin(q.z) - cos(q.x), sin(q.x) - cos(q.y)) * a; }
      vec3 w = vec3(sin(uT) * 20., 15., cos(uT) * 20.) - p; f += w / max(dot(w, w), 20.) * 60.; f += (home() - p) * .8;
      v = (v + f * uDt) * (1. - uDt * 1.2); oP = vec4(p + v * uDt, 1.); oV = vec4(v, 0.); }`,
    { tP: { value: null }, tV: { value: null }, uT: { value: 0 }, uDt: { value: 1 / 60 } });
  const quad = new FullScreenQuad();
  const to = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); quad.render(renderer); };
  to(init, a);
  const dg = new THREE.BufferGeometry();
  dg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { tP: { value: null }, uH: { value: h } },
    vertexShader: `uniform sampler2D tP; uniform float uH; void main(){ vec3 p = texelFetch(tP, ivec2(gl_VertexID % ${side}, gl_VertexID / ${side}), 0).xyz; vec4 mv = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = max(1., .16 * projectionMatrix[1][1] * uH * .5 / -mv.z); }`,
    fragmentShader: `out vec4 o; void main(){ o = vec4(1., .55, .22, smoothstep(.5, 0., length(gl_PointCoord - .5)) * ${count > 5e5 ? "0.15" : "0.5"}); }`,
  }));
  dust.frustumCulled = false;
  scene.add(dust);

  const half = (W, H, n = 1, depth = false) => new THREE.WebGLRenderTarget(W, H, { count: n, type: THREE.HalfFloatType, depthBuffer: depth, ...(depth ? { depthTexture: new THREE.DepthTexture(W, H, THREE.FloatType) } : {}) });
  const [W2, H2] = [w >> 1, h >> 1];
  const main = half(w, h, 1, true);
  let hist = half(w, h), next = half(w, h);
  const coc = half(w, h, 2), cocB = half(W2, H2), b64 = half(W2, H2), near = half(W2, H2), far = half(W2, H2), comp = half(w, h);
  const kernel = [[], []];
  for (let i = 0; i < 80; i++) { const r = Math.sqrt(i / 80), t = i * 2.39996323; kernel[i % 5 ? 0 : 1].push(new THREE.Vector2(r * Math.cos(t), r * Math.sin(t))); }
  const inv = new THREE.Vector2(1 / w, 1 / h);
  const resolve = raw(`in vec2 vUv; out vec4 o; uniform sampler2D tC, tH, tD; uniform mat4 uRe; uniform vec2 uInv;
    void main(){ vec3 c = texture(tC, vUv).rgb, lo = c, hi = c; float d = 1.;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 q = vUv + vec2(x, y) * uInv; vec3 s = texture(tC, q).rgb; lo = min(lo, s); hi = max(hi, s); d = min(d, texture(tD, q).r); }
      vec4 p = uRe * vec4(vec3(vUv, d) * 2. - 1., 1.); vec2 u = p.xy / p.w * .5 + .5;
      bool out_ = any(lessThan(u, vec2(0.))) || any(greaterThan(u, vec2(1.)));
      o = vec4(mix(clamp(texture(tH, u).rgb, lo, hi), c, out_ ? 1. : .1), 1.); }`,
    { tC: { value: main.texture }, tH: { value: null }, tD: { value: main.depthTexture }, uRe: { value: new THREE.Matrix4() }, uInv: { value: inv } });
  const cocM = raw(`in vec2 vUv; layout(location=0) out vec4 oN; layout(location=1) out vec4 oF; uniform sampler2D tD;
    void main(){ float d = texture(tD, vUv).r; float z = .5 * 500. / (500. - d * 499.5) - ${FOCUS.toFixed(1)}; float c = smoothstep(0., ${RANGE.toFixed(1)}, abs(z)); oN = vec4(step(z, 0.) * c); oF = vec4(step(0., z) * c); }`, { tD: { value: main.depthTexture } });
  const cocBlur = raw(`in vec2 vUv; out vec4 o; uniform sampler2D tC; uniform vec2 uInv; void main(){ float s = 0.; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) s += texture(tC, vUv + vec2(x, y) * uInv * 2.).r; o = vec4(s / 25.); }`, { tC: { value: coc.textures[0] }, uInv: { value: inv } });
  const m64 = raw(`in vec2 vUv; out vec4 o; uniform sampler2D tI, tK; uniform vec2 uInv, uP[64]; void main(){ float c = texture(tK, vUv).r; vec3 s = vec3(0.); for (int i = 0; i < 64; i++) s += texture(tI, vUv + uInv * ${BOKEH.toFixed(1)} * c * uP[i]).rgb; o = vec4(s / 64., c); }`, { tI: { value: null }, tK: { value: null }, uInv: { value: inv }, uP: { value: kernel[0] } });
  const m16 = raw(`in vec2 vUv; out vec4 o; uniform sampler2D tI; uniform vec2 uInv, uP[16]; void main(){ vec4 c = texture(tI, vUv); vec3 s = c.rgb; for (int i = 0; i < 16; i++) s = max(s, texture(tI, vUv + uInv * ${BOKEH.toFixed(1)} * c.a * uP[i]).rgb); o = vec4(s, c.a); }`, { tI: { value: b64.texture }, uInv: { value: inv }, uP: { value: kernel[1] } });
  const mix_ = raw(`in vec2 vUv; out vec4 o; uniform sampler2D tI, tN, tF; void main(){ vec4 n = texture(tN, vUv), f = texture(tF, vUv); vec3 c = texture(tI, vUv).rgb; c = mix(c, f.rgb, min(f.a, .5) * 2.); o = vec4(mix(c, n.rgb, min(n.a, .5) * 2.), 1.); }`, { tI: { value: null }, tN: { value: near.texture }, tF: { value: far.texture } });
  const outM = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: V, uniforms: { tI: { value: comp.texture } }, depthTest: false,
    fragmentShader: `in vec2 vUv; out vec4 o; uniform sampler2D tI; void main(){ vec3 c = texture(tI, vUv).rgb; c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14); o = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.); }` });

  const prev = new THREE.Matrix4(), now = new THREE.Matrix4();
  let k = 0;
  const halton = (i, base) => { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; };
  const sim = () => {
    step.uniforms.tP.value = a.textures[0];
    step.uniforms.tV.value = a.textures[1];
    to(step, b);
    [a, b] = [b, a];
    renderer.setRenderTarget(null);
  };
  const draw = () => {
    dust.material.uniforms.tP.value = a.textures[0];
    k = (k + 1) % 32;
    camera.setViewOffset(w, h, halton(k + 1, 2) - 0.5, halton(k + 1, 3) - 0.5, w, h);
    camera.updateMatrixWorld();
    now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    resolve.uniforms.uRe.value.copy(now).invert().premultiply(prev);
    renderer.setRenderTarget(main);
    renderer.render(scene, camera);
    resolve.uniforms.tH.value = hist.texture;
    to(resolve, next);
    [hist, next] = [next, hist];
    prev.copy(now);
    to(cocM, coc);
    to(cocBlur, cocB);
    m64.uniforms.tI.value = mix_.uniforms.tI.value = hist.texture;
    m64.uniforms.tK.value = cocB.texture;
    to(m64, b64); to(m16, near);
    m64.uniforms.tK.value = coc.textures[1];
    to(m64, b64); to(m16, far);
    to(mix_, comp);
    to(outM, null);
  };
  cameraAt(camera, 0);
  const t0 = performance.now();
  await renderer.compileAsync(scene, camera);
  const compileMs = performance.now() - t0;
  const timed = async (work) => {
    if (!ext) { work(); await new Promise((r) => setTimeout(r)); return null; }
    const q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    work();
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    gl.flush();
    const end = performance.now() + 2000;
    while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && performance.now() < end) await new Promise((r) => setTimeout(r));
    const ns = gl.getParameter(ext.GPU_DISJOINT_EXT) ? null : gl.getQueryParameter(q, gl.QUERY_RESULT);
    gl.deleteQuery(q);
    return ns === null ? null : ns / 1e6;
  };
  return {
    canvas: renderer.domElement, compileMs, backend: "webgl2", renderer,
    set(t, dt) { step.uniforms.uT.value = t; step.uniforms.uDt.value = dt; cameraAt(camera, t); },
    frame() { sim(); draw(); }, sim, timed,
    dispose() { renderer.dispose(); renderer.forceContextLoss(); },
  };
}
