import * as THREE from 'three';

// The scene was tuned for three.js r128, which treated colours as raw values and used
// "legacy" light units. Turning colour management off keeps hex colours as authored;
// the renderer is set to linear output in main.ts, and light intensities are scaled by
// LIGHT_SCALE to match the old (non-physical) lighting model.
// This module must be imported before anything that creates a THREE.Color.
THREE.ColorManagement.enabled = false;

export const LIGHT_SCALE = Math.PI;
