import * as THREE from 'three';
import { clamp } from './util/math';
import type { View } from './view';
import { spriteScale } from './world/sprites';
import type { Surface } from './world/surface';
import { water } from './world/water';

export interface LayoutDeps {
  stage: HTMLElement;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  view: View;
  surface: Surface;
  /** Most pixels to render at the current quality. */
  pixelBudget: () => number;
}

/** Keeps the hunting ground framed on any screen. Re-runs whenever the stage resizes, or when called. */
export function setupLayout({ stage, renderer, camera, view, surface, pixelBudget }: LayoutDeps): () => void {
  function layout(): void {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(pixelBudget() / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const a = camera.aspect, tanHalf = view.tanHalf;
    // pull the camera back on narrow screens so the scene still fits
    const camZ = Math.max(11, 4.6 / (tanHalf * a) - 3);
    view.camBase.set(0, -4.2, camZ);
    const halfAt = (z: number) => (camZ - z) * tanHalf * a;
    view.patrolAmpX = clamp(halfAt(-4) - 2.6, 1.2, 7.5);
    view.sealZoneX = clamp(halfAt(-2) - 1.6, 0.8, 7);
    water.uVisibility.value = camZ + 21;
    surface.uniforms.uSunPos.value.set(-2.5, camZ - 6);
    spriteScale.value = renderer.domElement.height / (2 * tanHalf);
  }

  if ('ResizeObserver' in window) new ResizeObserver(layout).observe(stage);
  else (window as Window).addEventListener('resize', layout);
  layout();
  return layout;
}
