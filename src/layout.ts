import * as THREE from 'three';
import { clamp } from './util/math';
import type { View } from './view';
import type { SandUniforms } from './world/sand';
import type { Surface } from './world/surface';

export interface LayoutDeps {
  stage: HTMLElement;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  view: View;
  fog: THREE.Fog;
  sand: SandUniforms;
  surface: Surface;
  /** uScale uniforms of every point-sprite material, so sprites keep their world size. */
  pointScales: Array<{ value: number }>;
}

/** Keeps the hunting ground framed on any screen and re-runs whenever the stage resizes. */
export function setupLayout(deps: LayoutDeps): () => void {
  const { stage, renderer, camera, view, fog, sand, surface, pointScales } = deps;

  function layout(): void {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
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
    fog.near = camZ * 0.35;
    fog.far = camZ + 34;
    sand.uFade.value.set(camZ + 16, camZ + 42);
    sand.uDetail.value.set(camZ + 8, camZ + 26);
    surface.uniforms.uFade.value.set(camZ + 14, camZ + 55);
    surface.uniforms.uSunPos.value.set(-2.5, camZ - 6);
    const sc = renderer.domElement.height / (2 * tanHalf);
    for (const u of pointScales) u.value = sc;
  }

  if ('ResizeObserver' in window) new ResizeObserver(layout).observe(stage);
  else (window as Window).addEventListener('resize', layout);
  layout();
  return layout;
}
