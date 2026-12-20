import * as THREE from 'three';
import type { Shark } from './shark/controller';
import type { SharkPoints } from './view';

export interface InputDeps {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  hint: HTMLElement;
  sealBtn: HTMLButtonElement;
  chargeBtn: HTMLButtonElement;
  points: SharkPoints;
  shark: Shark;
  /** Puts a seal at the surface at world (x, z). */
  addSeal: (x: number, z: number) => void;
  /** Puts a seal somewhere random in the seal zone. */
  randomSeal: () => void;
}

/** Smoothed pointer position in normalised device coordinates, used for camera parallax. */
export interface Pointer {
  x: number;
  y: number;
  inside: boolean;
  sx: number;
  sy: number;
}

/**
 * Pointer, button and keyboard controls:
 * tap the surface to add a seal, tap the shark to make it charge,
 * tap open water to make it lunge there; S adds a seal and C makes it charge.
 */
export function setupInput(deps: InputDeps): Pointer {
  const { canvas, camera, hint, sealBtn, chargeBtn, points, shark, addSeal, randomSeal } = deps;
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), tRay = new THREE.Vector3();
  const pointer: Pointer = { x: 0, y: 0, inside: false, sx: 0, sy: 0 };

  function castFrom(e: PointerEvent): THREE.Ray {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray;
  }
  const overShark = (ray: THREE.Ray) => ray.distanceSqToSegment(points.snoutW, points.tailW) < 0.85 * 0.85;

  const coarse = !!window.matchMedia?.('(pointer: coarse)').matches;
  hint.textContent = coarse
    ? 'Tap the surface to put a seal there, or tap the shark to make it charge.'
    : 'Click the surface to put a seal there, or click the shark to make it charge.';
  let hintGone = false;
  const dismissHint = () => {
    if (!hintGone) {
      hintGone = true;
      hint.classList.add('gone');
    }
  };

  let down: { x: number; y: number; t: number } | null = null;
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    pointer.inside = true;
    if (e.pointerType === 'mouse') canvas.style.cursor = overShark(castFrom(e)) ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => { pointer.inside = false; });
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointercancel', () => { down = null; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), held = performance.now() - down.t;
    down = null;
    if (moved > 12 || held > 700) return; // a drag or long press, not a tap
    dismissHint();
    const ray = castFrom(e);
    if (overShark(ray)) { shark.charge(); return; }
    if (ray.direction.y > 0.02) {
      const k = -ray.origin.y / ray.direction.y;
      if (k < 80) { addSeal(ray.origin.x + ray.direction.x * k, ray.origin.z + ray.direction.z * k); return; }
    }
    tRay.copy(ray.direction).multiplyScalar(Math.max(4, camera.position.distanceTo(shark.state.pos))).add(ray.origin);
    shark.lunge(tRay);
  });

  sealBtn.addEventListener('click', () => { dismissHint(); randomSeal(); });
  chargeBtn.addEventListener('click', () => { dismissHint(); shark.charge(); });
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { dismissHint(); randomSeal(); }
    else if (k === 'c') { dismissHint(); shark.charge(); }
  });

  return pointer;
}
