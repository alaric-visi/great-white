# Great White

An interactive 3D underwater scene depicting a great white shark hunting beneath the ocean surface beside a kelp forest, built with **Three.js**, **TypeScript**, and **Vite**. All geometry, textures, animations, shaders, and particle effects are generated procedurally at runtime with zero external media assets.

![Great white shark patrolling a kelp forest in daylight](docs/screenshots/day-patrol.png)

## Screenshots

| Day Mode (Patrol & Baitfish School) | Night Mode (Bioluminescence) |
| --- | --- |
| ![Day mode patrol](docs/screenshots/day-patrol.png) | ![Night mode with bioluminescent plankton](docs/screenshots/night-mode.png) |

| Post-Strike Surface Breach (Bubbles & Plume) |
| --- |
| ![Surface breach aftermath with bubbles and red plume](docs/screenshots/seal-hunt.png) |

## Interactive Controls

| Action | Input |
| --- | --- |
| Place a seal at the surface (shark stalks and breaches) | Click / tap the water surface |
| Add a seal at a random position (up to 3 at once) | Press **S** or click **Add a seal** |
| Trigger a charge toward the camera | Click / tap the shark, press **C**, or click **Make it charge** |
| Make the shark lunge toward a point | Click / tap open water |
| Camera parallax | Move pointer inside the viewport |

The scene automatically follows the OS colour scheme (`prefers-color-scheme`) and blends smoothly between **day** and **night** palettes. You can override the theme by setting `data-theme="light"` or `data-theme="dark"` on `<html>`. It also honours `prefers-reduced-motion` by suppressing camera parallax, screen shake, and ambient drift.

## Architecture Overview

```mermaid
flowchart TD
    Main["src/main.ts<br/>Renderer, Fixed Build Order & Loop"] --> Setup["src/setup.ts<br/>Legacy ColorManagement Off"]
    Main --> Theme["src/theme.ts<br/>Day/Night Palette Blending"]
    Main --> Layout["src/layout.ts<br/>Responsive Framing & Fog"]
    Main --> Input["src/input.ts<br/>Raycasting & Controls"]
    Main --> World["src/world/<br/>Terrain, Sand, Surface, Kelp,<br/>Rocks, Rays, Snow, Bubbles, Pools"]
    Main --> Creatures["src/creatures/<br/>Baitfish Boids & Seals"]
    Main --> Shark["src/shark/<br/>model.ts + controller.ts"]
    Shark --> Effects["world/effects.ts<br/>Splashes, Foam, Blood, Bubbles"]
```

### Project Layout

```text
index.html                  Page markup; WebGL canvas is mounted at runtime
src/
  main.ts                   Entry point, WebGLRenderer setup, fixed build order, frame loop
  setup.ts                  Disables THREE.ColorManagement before any THREE.Color creation
  styles.css                HUD & responsive styling, light/dark CSS custom properties
  view.ts                   Shared state interfaces: View, SharkPoints, Feedback
  layout.ts                 ResizeObserver framing, dynamic fog & point-sprite scaling
  theme.ts                  Smooth day/night palette blending + MutationObserver
  input.ts                  Pointer/touch raycasting, button & keyboard handlers
  util/
    math.ts                 clamp, lerp, damp, dampAngle, smoothstep, wrapAngle
    motion.ts               prefers-reduced-motion media query flags
    random.ts               Seeded deterministic PRNG (rr, rand)
  world/
    terrain.ts              Shared heightfield function (sandAt) & DUNE_GLSL snippet
    sand.ts                 Custom GLSL seabed shader with animated Voronoi caustics
    surface.ts              Underside water shader: Snell's window, TIR & ripple queue
    rocks.ts                Procedural seabed boulders used for rendering & avoidance
    kelp.ts                 15 dynamic ribbon stalks with vertex-updated sway/twist
    rays.ts                 Additive volumetric sun-ray shafts drifting overhead
    snow.ts                 520 marine-snow sprites that twinkle as plankton at night
    bubbles.ts              Rising bubble pool + seabed vent emitters
    particles.ts            Reusable instanced-style ShaderMaterial ParticlePool
    effects.ts              High-level splash, foam, blood & bubble-burst triggers
  creatures/
    school.ts               90-fish InstancedMesh boids school with tail-wag vertex shader
    seals.ts                Up to 3 surface seals with articulated flippers & panic state
  shark/
    model.ts                Lofted procedural body, teeth, eyes, gills, fins & posing rig
    controller.ts           9-mode hunting state machine, steering & dynamic swimming wave
```

## Technical Deep Dive

### 1. Color Pipeline & Port Fidelity

This project originated as a single-file Three.js r128 sketch and was ported to modern **Three.js 0.187** with strict TypeScript. To preserve the exact authored look:

- **`src/setup.ts`** sets `THREE.ColorManagement.enabled = false` before any `THREE.Color` is constructed, and `src/main.ts` sets `renderer.outputColorSpace = THREE.LinearSRGBColorSpace` so hex colors render without automatic sRGB conversion.
- **Light intensities** are multiplied by `LIGHT_SCALE = Math.PI` (`src/setup.ts`) to match r128's non-physical legacy lighting scale.
- **Deterministic layout**: All world placement uses a seeded PRNG (`src/util/random.ts`). `src/main.ts` constructs world elements in a fixed order so the scene layout is reproducible on every load.

### 2. Custom GLSL Shaders

#### Seabed & Caustics (`src/world/sand.ts`)
- A 180×180 subdivided `PlaneGeometry` displaced in the vertex shader using the shared `DUNE_GLSL` heightfield from `src/world/terrain.ts`, with finite-difference surface normals.
- The fragment shader blends value noise for dune tonal variation and overlays two counter-drifting layers of **Voronoi cell-edge caustics** (`sqrt(d2) - sqrt(d1)`).
- Receives a dynamic soft radial shadow (`uShadow`) projected beneath the shark, attenuating both diffuse light and caustics inside the shadow radius.
- Integrates Three.js fog chunks (`#include <fog_vertex>` / `<fog_fragment>`) and fades alpha near the horizon (`uFade`).

#### Water Surface from Below (`src/world/surface.ts`)
- Models the underside of the ocean surface with **Snell's window** (`smoothstep(0.26, 0.5, cosI)`), **total internal reflection** outside the critical angle, a bright horizon rim, and a drifting sun-disc highlight.
- Combines four directional cosine wave octaves for surface normals plus a **fixed ring buffer of 8 radial ripple slots** (`uRip[8]`), driven by seal drops, strikes, and breaches.

#### Marine Snow & Particle Pools (`src/world/snow.ts`, `src/world/particles.ts`)
- Custom `THREE.Points` shaders with perspective-accurate `gl_PointSize` scaled by `uScale = canvasHeight / (2 * tan(fov / 2))` updated on every resize (`src/layout.ts`).
- Separate reusable `ParticlePool` instances handle **blood plumes** (900 particles), **surface foam** (320 particles), and **nighttime bioluminescent sparks** (400 additive cyan particles).

### 3. Procedural Shark Model (`src/shark/model.ts`)

The great white is constructed as a lofted tube (`SL = 4.6`, `NS = 72` longitudinal rings × `NA = 40` circumferential vertices) with:

- **Profile shaping**: Dorsal/ventral height curves (`hOf`), lateral width taper with caudal keel flare (`wOf`), flattened snout underside (`flatOf`), and countershading with a jagged grey-to-white lateral boundary.
- **Cut-out jaw & interior mouth**: Triangles straddling the mouth line are omitted to form an openable jaw gap; `bodyMat.onBeforeCompile` flips back-facing fragments to dark crimson (`vec3(0.32, 0.04, 0.06)`).
- **Articulated pose rig** (`pose(...)`): Every frame applies lower jaw rotation around hinge `(HY, HZ)`, upper snout lift around `(H2Y, H2Z)`, upper jaw protrusion, eye rolling, pectoral fin pitch/lift, and a **lamnid swimming wave** (`bend(s)`) where the anterior body stays stiff while lateral displacement grows steeply toward the caudal fin, bowed along the current turning curvature.

### 4. Hunting State Machine & Steering (`src/shark/controller.ts`)

The shark uses a 9-mode finite state machine:

```text
patrol -> stalk -> strike -> breach -> thrash -> recover -> patrol
  |                                               ^
  +---> charge -> veer ---------------------------+
  +---> lunge ------------------------------------+
```

- **Steering & physics**: Angular velocity integrates heading and pitch smoothly so turns ease in and out; linear velocity trails the heading slightly for subtle sideslip in hard turns; banking roll, body curvature, and pectoral angle-of-attack are all derived from live `yawRate` and `pitchUp`.
- **Tail-beat coupling**: Frequency and amplitude follow required thrust (high during strikes/breaches, damped during glides).
- **Ballistic breach**: Above `y = -1.4`, gravity (`9.8 m/s²`) acts on the shark with a surface splash triggered when the snout and body cross `y = 0`.
- **Impact feedback**: Strikes trigger brief slow-motion easing (`ts` blended down to `0.28×`), damped camera shake, and a red vignette flash.
- **Nighttime bioluminescence**: When `theme.state.m > 0.05` and speed exceeds `1.8`, the shark sheds glowing cyan spark particles from its tail tip (`tailW`).

### 5. Creatures

- **Baitfish School (`src/creatures/school.ts`)**: 90 fish rendered in a single `THREE.InstancedMesh` with a per-instance `aPhase` vertex-shader tail wag. Steered with cohesion, alignment, separation, homing, and active evasion away from the shark's snout-to-tail segment. Eaten fish respawn behind the school after a cooldown.
- **Seals (`src/creatures/seals.ts`)**: Up to 3 articulated seals drifting and paddling at the surface, turning inward at zone boundaries and entering a panicked swim state (`panic > 0`) when stalked.

### 6. Responsive Framing & Accessibility

- **`src/layout.ts`** attaches a `ResizeObserver` to `#stage` and pulls the camera back on narrow/portrait aspect ratios (`camZ = max(11, 4.6 / (tanHalf * aspect) - 3)`), scaling fog bounds, shader fade ranges, patrol/seal zones, and point-sprite sizes together.
- **Screen-reader live region**: `#live` (`aria-live="polite"`) announces state changes such as seal placement and the 3-seal limit.
- **WebGL fallback**: Gracefully displays an inline message if WebGL context creation fails.

## Getting Started

Requires **Node.js 20.19+** or **22.12+** (for Vite 8).

```bash
npm install
npm run dev
```

### Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Starts the Vite dev server with hot module replacement |
| `npm run build` | Type-checks with `tsc --noEmit` and builds the static bundle to `dist/` |
| `npm run preview` | Serves the production build locally |
| `npm run typecheck` | Runs TypeScript type-checking without emitting files |

The build uses relative paths (`base: './'`) and bundles `@fontsource/archivo` locally, so `dist/` is fully self-contained and requires no runtime network access.
