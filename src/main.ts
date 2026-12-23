// Must come first: switches off colour management before any THREE.Color is made.
import './setup';
import '@fontsource/archivo/400.css';
import '@fontsource/archivo/500.css';
import '@fontsource/archivo/600.css';
import './styles.css';

import * as THREE from 'three';
import { createSchool } from './creatures/school';
import { createSeals } from './creatures/seals';
import { setupInput } from './input';
import { setupLayout } from './layout';
import { LEVELS, createGovernor, startingLevel } from './quality';
import { createShark } from './shark/controller';
import { createSharkModel } from './shark/model';
import { createTheme } from './theme';
import { clamp, damp, lerp, smoothstep } from './util/math';
import { MOTION, REDUCED } from './util/motion';
import { rr } from './util/random';
import type { Feedback, SharkPoints, View } from './view';
import { createBackdrop } from './world/backdrop';
import { createBubbles, createVents } from './world/bubbles';
import { createEffects } from './world/effects';
import { createKelp } from './world/kelp';
import { ParticlePool } from './world/particles';
import { createRays } from './world/rays';
import { createReef } from './world/reef';
import { createRocks } from './world/rocks';
import { createSand } from './world/sand';
import { createSnow } from './world/snow';
import { createSurface } from './world/surface';
import { KEY_DIR, water } from './world/water';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

const stage = byId<HTMLDivElement>('stage');
const hintEl = byId<HTMLParagraphElement>('hint');
const sealBtn = byId<HTMLButtonElement>('sealBtn');
const chargeBtn = byId<HTMLButtonElement>('chargeBtn');
const liveEl = byId<HTMLParagraphElement>('live');
const flashEl = byId<HTMLDivElement>('flash');

function fail(msg: string): void {
  const d = document.createElement('div');
  d.className = 'fallback';
  d.textContent = msg;
  stage.appendChild(d);
  const bar = document.querySelector<HTMLElement>('.bar');
  if (bar) bar.style.display = 'none';
}

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
}

/** Sunlight, casting shadows over the whole hunting ground. */
function createKeyLight(): THREE.DirectionalLight {
  const key = new THREE.DirectionalLight();
  key.target.position.set(0, -8, -9);
  key.position.copy(key.target.position).addScaledVector(KEY_DIR, 30);
  const { camera } = key.shadow, reach = 20;
  camera.left = camera.bottom = -reach;
  camera.right = camera.top = reach;
  camera.near = 5;
  camera.far = 50;
  key.shadow.radius = 2.5; // water softens shadows
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.05;
  key.shadow.intensity = 0.85;
  return key;
}

function setShadowSize(key: THREE.DirectionalLight, size: number): void {
  key.castShadow = size > 0;
  if (key.shadow.mapSize.x === size) return;
  key.shadow.map?.dispose();
  key.shadow.map = null;
  if (size) key.shadow.mapSize.set(size, size);
}

function start(renderer: THREE.WebGLRenderer): void {
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // see setup.ts
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'A great white shark hunting below the surface beside a kelp forest');
  stage.insertBefore(canvas, stage.firstChild);

  // ─── Scene, camera, lights ────────────────────────────────────────────
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  const view: View = {
    camBase: new THREE.Vector3(0, -4.2, 11),
    camLook: new THREE.Vector3(0, -2.4, -2),
    tanHalf: Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)),
    patrolAmpX: 7,
    sealZoneX: 5,
  };

  const hemi = new THREE.HemisphereLight();
  const key = createKeyLight();
  const rim = new THREE.DirectionalLight();
  rim.position.set(5, 2.5, -6);
  scene.add(hemi, key, key.target, rim);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // refreshed every other frame, in the frame loop

  // ─── World ────────────────────────────────────────────────────────────
  createBackdrop(scene);
  const rocks = createRocks(scene);
  const sand = createSand(scene, rocks);
  createKelp(scene);
  createReef(scene, rocks);
  const rays = createRays(scene);
  const snow = createSnow(scene);
  const bubbles = createBubbles(scene);
  const vents = createVents(bubbles);
  const surface = createSurface(scene);
  const blood = new ParticlePool(scene, { count: 900, renderOrder: 3, wisps: 1 });
  const foam = new ParticlePool(scene, { count: 320, renderOrder: 6, wisps: 0.6 });
  const sparks = new ParticlePool(scene, { count: 400, renderOrder: 4, additive: true });
  const pools = [blood, foam, sparks];
  const effects = createEffects({ surface, bubbles, foam, blood });

  // ─── Creatures ────────────────────────────────────────────────────────
  const points: SharkPoints = { biteW: new THREE.Vector3(), snoutW: new THREE.Vector3(), tailW: new THREE.Vector3() };
  const school = createSchool(scene, view, points);
  const seals = createSeals(scene, view, bubbles, surface);
  const model = createSharkModel(scene);

  const theme = createTheme({ hemi, key, rim, sand: sand.uniforms, rays, snow, bubbles, surface, blood, foam, sparks });

  // ─── Quality ──────────────────────────────────────────────────────────
  const memoryGB = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const { level, pinned } = startingLevel(location.search, navigator.hardwareConcurrency || 4, memoryGB);
  const governor = createGovernor(level, pinned, applyQuality);
  const layout = setupLayout({ stage, renderer, camera, view, surface, pixelBudget: () => LEVELS[governor.level].pixels });
  function applyQuality(to: number): void {
    const { shadow, shafts } = LEVELS[to];
    setShadowSize(key, shadow);
    rays.setSheets(shafts);
    layout();
  }
  applyQuality(level);

  const say = (msg: string) => { liveEl.textContent = msg; };
  const feedback: Feedback = { slow: 0, shake: 0, flash: 0 };
  const shark = createShark({
    scene, camera, view, model, points, seals, school, effects, sparks, sand: sand.uniforms, key, theme, rocks, feedback, say,
  });

  function addSeal(x: number, z: number): void {
    if (seals.list.filter((s) => !s.held).length >= 3) {
      say('There are already three seals at the surface.');
      return;
    }
    seals.make(clamp(x, -view.sealZoneX, view.sealZoneX), clamp(z, -5.5, 2));
    say('A seal is resting at the surface.');
    if (shark.state.mode === 'patrol') shark.state.wait = Math.max(shark.state.wait, 1.2);
  }
  const randomSeal = () => addSeal(rr(-view.sealZoneX, view.sealZoneX), rr(-4.5, 1.5));

  const pointer = setupInput({ canvas, camera, hint: hintEl, sealBtn, chargeBtn, points, shark, addSeal, randomSeal });

  // ─── Frame update ─────────────────────────────────────────────────────
  let time = 0, simT = 0;
  function update(dt: number, real: number): void {
    time += real;
    simT += dt;
    theme.state.m = damp(theme.state.m, theme.state.target, 4, real);
    theme.apply();

    // camera: gentle parallax toward the pointer, plus shake on impacts
    const par = REDUCED ? 0 : 1;
    pointer.sx = damp(pointer.sx, pointer.inside ? pointer.x : 0, 1.6, real);
    pointer.sy = damp(pointer.sy, pointer.inside ? pointer.y : 0, 1.6, real);
    feedback.shake *= Math.exp(-4.5 * real);
    feedback.flash *= Math.exp(-3.2 * real);
    const sh = REDUCED ? 0 : feedback.shake;
    const { camBase, camLook } = view;
    camera.position.set(
      camBase.x + pointer.sx * 0.8 * par + Math.sin(time * 61) * sh * 0.4,
      camBase.y + pointer.sy * 0.4 * par + Math.sin(time * 47 + 1) * sh * 0.3,
      camBase.z,
    );
    camera.lookAt(camLook.x + pointer.sx * 0.4 * par + Math.sin(time * 53) * sh * 0.5, camLook.y + Math.cos(time * 41) * sh * 0.4, camLook.z);
    camera.updateMatrixWorld();
    flashEl.style.opacity = feedback.flash.toFixed(3);

    shark.update(dt, simT);
    seals.update(dt, simT);
    school.update(dt, simT);
    vents.update(dt);
    bubbles.update(dt);
    for (const p of pools) p.update(dt);
    surface.update(dt);
    water.uTime.value = simT * MOTION;
  }

  theme.read();
  theme.apply();
  renderer.compile(scene, camera); // includes things not on screen yet, which would otherwise stutter when they first appear
  let last = -1, frames = 0;
  renderer.setAnimationLoop((now: number) => {
    if (last >= 0) governor.frame(now - last);
    const real = last < 0 ? 0 : Math.min((now - last) / 1000, 1 / 20);
    last = now;
    if (feedback.slow > 0) feedback.slow -= real;
    // slow motion eases out over the last moments of the bite
    const ts = lerp(1, 0.28, smoothstep(0, 0.45, feedback.slow));
    update(real * ts, real);
    renderer.shadowMap.needsUpdate = frames++ % 2 === 0;
    renderer.render(scene, camera);
  });
}

const renderer = createRenderer();
if (renderer) start(renderer);
else fail('This little aquarium needs WebGL, which isn’t available in this browser.');
