// WebGPURenderer: compute particles, TRAA, depth of field, filmic tone mapping. `forceWebGL` runs the same source on
// three.js's own WebGL 2 backend, where compute becomes transform feedback.
import * as THREE from "three/webgpu";
import { Fn, uniform, instancedArray, instanceIndex, vec3, vec4, float, sin, cos, hash, mrt, output, velocity, pass, uv, length, smoothstep, max } from "three/tsl";
import { taau } from "three/addons/tsl/display/TAAUNode.js";
import { traa } from "three/addons/tsl/display/TRAANode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import { BOKEH, FOCUS, PROFILE, RANGE, cameraAt, places } from "./scene.js";

export async function make({ count, w, h, forceWebGL, scale = 1, post = true }) {
  const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL, powerPreference: "high-performance" });
  await renderer.init();
  renderer.frameAutoUpdate = false; // else a second draw between two screen frames skips every effect pass
  renderer.toneMapping = THREE.AgXToneMapping;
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

  const pos = instancedArray(count, "vec3");
  const vel = instancedArray(count, "vec3");
  const uT = uniform(0), uDt = uniform(1 / 60);
  const home = Fn(() => vec3(hash(instanceIndex).sub(0.5).mul(120), hash(instanceIndex.add(count)).mul(40), hash(instanceIndex.add(count * 2)).sub(0.5).mul(120)));
  const init = Fn(() => { pos.element(instanceIndex).assign(home()); vel.element(instanceIndex).assign(vec3(0)); })().compute(count);
  const step = Fn(() => {
    const p = pos.element(instanceIndex), v = vel.element(instanceIndex);
    const f = vec3(0).toVar();
    for (let o = 0; o < 3; o++) {
      const k = 0.06 * 2 ** o, a = 6 / 2 ** o;
      const q = p.mul(k).add(vec3(uT.mul(0.3), o, uT.mul(0.2)));
      f.addAssign(vec3(sin(q.y).sub(cos(q.z)), sin(q.z).sub(cos(q.x)), sin(q.x).sub(cos(q.y))).mul(a));
    }
    const well = vec3(sin(uT).mul(20), 15, cos(uT).mul(20)).sub(p);
    f.addAssign(well.div(max(well.dot(well), 20)).mul(60));
    f.addAssign(home().sub(p).mul(0.8));
    v.assign(v.add(f.mul(uDt)).mul(float(1).sub(uDt.mul(1.2))));
    p.addAssign(v.mul(uDt));
  })().compute(count);
  await renderer.computeAsync(init);
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  mat.positionNode = pos.toAttribute();
  mat.scaleNode = float(0.16);
  mat.colorNode = vec4(1, 0.55, 0.22, smoothstep(0.5, 0, length(uv().sub(0.5))).mul(count > 5e5 ? 0.15 : 0.5));
  mat.mrtNode = mrt({ velocity: vec4(0) });
  const dust = new THREE.Sprite(mat);
  dust.count = count;
  dust.frustumCulled = false;
  scene.add(dust);

  const pipeline = new THREE.RenderPipeline(renderer);
  const p = pass(scene, camera);
  p.setMRT(mrt({ output, velocity }));
  if (scale < 1) p.setResolutionScale(scale);
  const aa = (scale < 1 ? taau : traa)(p.getTextureNode("output"), p.getTextureNode("depth"), p.getTextureNode("velocity"), camera);
  pipeline.outputNode = post ? dof(aa, p.getViewZNode(), FOCUS, RANGE, BOKEH) : aa;
  cameraAt(camera, 0);
  const t0 = performance.now();
  await renderer.compileAsync(scene, camera);
  const compileMs = performance.now() - t0;
  const timer = new THREE.GPUTimer(renderer);
  const timed = async (work) => {
    timer.begin();
    work();
    let done = false;
    const result = timer.end().then((v) => { done = true; return v?.delta ?? null; });
    await null;
    // Results are only collected when a frame is counted, so collect them while waiting.
    for (let i = 0; !done && i < 500; i++) { await new Promise((r) => setTimeout(r, 1)); renderer.backend.resolveTimestamps(); }
    return done ? result : null;
  };
  const sim = () => renderer.compute(step);
  const draw = () => pipeline.render();
  return {
    canvas: renderer.domElement, compileMs, backend: renderer.backend.isWebGPUBackend ? "webgpu" : "webgl2", renderer,
    set(t, dt) { uT.value = t; uDt.value = dt; cameraAt(camera, t); },
    nextFrame() { renderer.updateFrame(uDt.value); }, frame() { renderer.updateFrame(uDt.value); sim(); draw(); }, sim, timed,
    dispose() { pipeline.dispose(); renderer.dispose(); },
  };
}
