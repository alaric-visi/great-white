import * as THREE from 'three';

/** Camera framing values that the layout recomputes whenever the stage is resized. */
export interface View {
  /** Where the camera sits before parallax and shake. */
  camBase: THREE.Vector3;
  /** Where the camera looks before parallax and shake. */
  camLook: THREE.Vector3;
  /** tan(fov / 2). */
  tanHalf: number;
  /** How far left and right the shark patrols, so it stays in frame on narrow screens. */
  patrolAmpX: number;
  /** How far left and right seals may drift. */
  sealZoneX: number;
}

/** Points on the shark in world space, refreshed every frame. Other creatures react to them. */
export interface SharkPoints {
  biteW: THREE.Vector3;
  snoutW: THREE.Vector3;
  tailW: THREE.Vector3;
}

/** Screen feedback shared between the hunt and the frame loop. */
export interface Feedback {
  /** Seconds of slow motion left. */
  slow: number;
  /** Camera shake amount. */
  shake: number;
  /** Red vignette flash opacity. */
  flash: number;
}
