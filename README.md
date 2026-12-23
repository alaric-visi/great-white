# Great White

An interactive 3D underwater scene depicting a great white shark hunting beneath the ocean surface beside a kelp forest and rocky reef, built with **Three.js**, **TypeScript**, and **Vite**. All geometry, textures, animations, shaders, and particle effects are generated procedurally at runtime with zero external media assets.

![Great white shark patrolling a kelp forest and reef in daylight](docs/screenshots/day-patrol.png)

## Screenshots

| Day Mode (Kelp Forest, Reef & Caustics) | Night Mode (Bioluminescence & Baitfish School) |
| --- | --- |
| ![Day mode patrol beside kelp forest and reef](docs/screenshots/day-patrol.png) | ![Night mode with bioluminescent plankton and baitfish school](docs/screenshots/night-mode.png) |

| Seal Hunt (Shark Turning Toward Surface Seals) |
| --- |
| ![Great white shark turning toward two dappled seals at the surface](docs/screenshots/seal-hunt.png) |

## Interactive Controls

| Action | Input |
| --- | --- |
| Place a seal at the surface (shark stalks and breaches) | Click / tap the water surface |
| Add a seal at a random position (up to 3 at once) | Press **S** or click **Add a seal** |
| Trigger a charge toward the camera | Click / tap the shark, press **C**, or click **Make it charge** |
| Make the shark lunge toward a point | Click / tap open water |
| Camera parallax | Move pointer inside the viewport |
| Force quality tier (0 = best, 4 = fastest) | Append `?quality=0` … `?quality=4` to the URL |

The scene automatically follows the OS colour scheme (`prefers-color-scheme`) and blends smoothly between **day** and **night** palettes. You can override the theme by setting `data-theme="light"` or `data-theme="dark"` on `<html>`. It also honours `prefers-reduced-motion` by suppressing camera parallax, screen shake, and ambient drift.

## Architecture Overview

```mermaid
flowchart TD
    Main["src/main.ts<br/>Renderer, Fixed Build Order & Loop"] --> Setup["src/setup.ts<br/>Legacy ColorManagement Off"]
    Main --> Theme["src/theme.ts<br/>Day/Night Palette Blending"]
    Main --> Layout["src/layout.ts<br/>Responsive Framing & Pixel Budget"]
    Main --> Quality["src/quality.ts<br/>Adaptive Quality Governor"]
    Main --> Input["src/input.ts<br/>Raycasting & Controls"]
    Main --> World["src/world/<br/>Water, Textures, Backdrop, Sand, Surface,<br/>Kelp, Rocks, Reef, Rays, Snow, Bubbles, Pools"]
    Main --> Creatures["src/creatures/<br/>Baitfish Boids & Seals"]
    Main --> Shark["src/shark/<br/>Body, Skin, Teeth, Fins, Rig & Controller"]
    Shark --> Effects["world/effects.ts<br/>Splashes, Foam, Blood & Bubbles"]
```

### Project Layout

```text
index.html                  Page markup; WebGL canvas is mounted at runtime
docs/
  graphics-plan.md          Graphics upgrade notes and performance measurements
  screenshots/              Captured day, night, and seal-hunt views
src/
  main.ts                   Entry point, WebGLRenderer setup, fixed build order, frame loop
  setup.ts                  Disables THREE.ColorManagement before any THREE.Color creation
  styles.css                HUD & responsive styling, light/dark CSS custom properties
  view.ts                   Shared state interfaces: View, SharkPoints, Feedback
  layout.ts                 ResizeObserver framing, pixel budget, visibility & sprite scaling
  quality.ts                5-step quality ladder & adaptive frame-time governor
  theme.ts                  Smooth day/night palette blending + MutationObserver
  input.ts                  Pointer/touch raycasting, button & keyboard handlers
  util/
    math.ts                 clamp, lerp, damp, dampAngle, smoothstep, wrapAngle
    motion.ts               prefers-reduced-motion media query flags
    random.ts               Seeded PRNGs: one for behaviour (rr, rand), one for scenery
    noise.ts                Tiling 3D value noise (noise3, fbm)
    geometry.ts             Lofting, fin generation, vertex painting & instancing helpers
  world/
    terrain.ts              Shared heightfield function (sandAt)
    water.ts                Unified underwater shader wrapper, absorption, caustics & reflections
    textures.ts             256² noise tile & 512² ray-bent caustic tile baked at start-up
    backdrop.ts             Full-screen far-plane water backdrop with anti-banding grain
    sand.ts                 Rippled seabed with shell grit, debris & rock-contact shading
    surface.ts              Underside water shader: Snell's window, TIR & 8-slot ripple buffer
    rocks.ts                Weathered mossy boulders used for rendering & shark avoidance
    reef.ts                 Instanced pebbles, grass, urchins, starfish, sea fans & sponges
    kelp.ts                 Giant kelp forests: stems, gas floats & blades animated on the GPU
    rays.ts                 Up to 4 instanced slanted sun-shaft sheets aligned to KEY_DIR
    snow.ts                 1,300 marine-snow sprites that twinkle as plankton at night
    sprites.ts              Shared point-sprite cloud infrastructure
    bubbles.ts              Rising bubble pool + seabed vent emitters
    particles.ts            Reusable ParticlePool for blood, foam & bioluminescent sparks
    effects.ts              High-level splash, foam, blood & bubble-burst triggers
  creatures/
    school.ts               190-fish InstancedMesh boids school with tail-wag vertex shader
    seals.ts                Up to 3 surface seals with articulated flippers & panic state
  shark/
    shape.ts                Body profile, mouth line & colour constants
    rig.ts                  Jaw, snout & lamnid swimming wave (GLSL + matching TS helpers)
    skin.ts                 Per-pixel procedural hide: countershading, gills, pores, scars
    body.ts                 Lofted torso, mouth cavity, palate, tongue & throat geometry
    teeth.ts                Two rows of teeth per jaw following the rig pose
    fins.ts                 Dorsal, pectoral, pelvic, anal & caudal fins with hide shader
    model.ts                Assembles and poses body, fins, teeth & rolling eyes
    controller.ts           9-mode hunting state machine, steering & physics
```

## Technical Deep Dive

### 1. Color Pipeline & Port Fidelity

This project originated as a single-file Three.js r128 sketch and has evolved into a modular **Three.js 0.187** + strict TypeScript application. To preserve the authored palette:

- **`src/setup.ts`** sets `THREE.ColorManagement.enabled = false` before any `THREE.Color` is constructed, and `src/main.ts` sets `renderer.outputColorSpace = THREE.LinearSRGBColorSpace` so hex colors render without automatic sRGB conversion.
- **Light intensities** are multiplied by `LIGHT_SCALE = Math.PI` (`src/setup.ts`) to match the legacy non-physical lighting scale.
- **Separate seeded PRNGs**: `src/util/random.ts` separates scenery placement from runtime behaviour so adding or tuning creature behaviour does not scramble the kelp forest or reef layout.

### 2. Unified Underwater Shader Model (`src/world/water.ts` & `textures.ts`)

Instead of relying on scene fog or post-processing passes, every lit underwater material passes through `underwater(material, options)`:

- **Wavelength-dependent absorption**: `throughWater()` attenuates RGB channels at different rates (`exp(-dist * vec3(0.024, 0.006, 0.003))`), so red disappears first with distance before blending into the directional water gradient.
- **Directional water backdrop & reflections**: `waterColor(dir)` blends zenith, horizon, and deep-water colors plus a sun glow lobe. It doubles as both the full-screen far-plane backdrop (`src/world/backdrop.ts`, with anti-banding dithering) and cheap Fresnel environment reflections on wet hide and eyes.
- **Baked caustics & noise tiles (`src/world/textures.ts`)**:
  - A **512×512 repeating caustic texture** baked at start-up by bending a **1024×1024 grid of light rays** through 18 wave components and splatting where they land. Two counter-drifting layers are projected along `KEY_DIR` onto upward-facing normals.
  - A **256×256 RGBA tiling noise texture** (height, slopes, fine grain) reused for sand ripples, rock weathering, shark skin, reef mottling, and sun shafts.
- **Shadow synchronization**: `renderer.shadowMap` uses `PCFShadowMap`, updated every other frame to cut shadow-pass cost in half. Meshes animated in the vertex shader share a matching `shadowMaterial(...)` depth shader so shadows move with kelp and swaying grass.

### 3. Environment & Biodiversity

- **Water Surface from Below (`src/world/surface.ts`)**: Renders **Snell's window**, **total internal reflection** outside the critical angle, a bright rim, sun glare, multi-octave swells/wind chop, and a **ring buffer of 8 radial ripple slots** (`uRip[8]`) triggered by seal drops, strikes, and breaches.
- **Rippled Seabed (`src/world/sand.ts`)**: Non-uniformly subdivided plane (denser in the foreground) displaced with `sandAt()`, shaded with meandering wave ripples, debris drifts, broken shell grit, and vertex-baked ambient occlusion around boulders.
- **Rocky Reef (`src/world/reef.ts`)**: Six instanced species/prop types (one draw call each) scattered across sand and upward-facing boulder vertices:
  - 420 weathered pebbles
  - 230 GPU-swaying sea grass tufts
  - 46 sea urchins
  - 34 starfish
  - 44 branching sea fans
  - 30 tube-sponge clusters
- **Giant Kelp & Sun Shafts (`src/world/kelp.ts`, `src/world/rays.ts`)**: Instanced kelp stalks, gas floats, and blades animated entirely on the GPU with backlit translucency, framed beneath up to 4 additive volumetric sun-shaft sheets aligned to `KEY_DIR`.
- **Atmosphere & Particle Pools (`src/world/snow.ts`, `bubbles.ts`, `particles.ts`)**: 1,300 GPU-drifting marine-snow specks (twinkling as bioluminescent plankton at night), rising bubble vents, and reusable `ParticlePool` systems for blood plumes (900), surface foam (320), and nocturnal sparks (400). Empty pools skip GPU upload and draw calls.

### 4. Procedural Shark Model (`src/shark/`)

The great white is split into focused geometry, shading, and rigging modules:

- **Lofted body & mouth cavity (`body.ts`, `shape.ts`)**: A high-resolution tube (`SL = 4.6`, 120 rings × 64 vertices, concentrated toward the head) split along a smooth mouth line with an interior palate, tongue, and dark throat.
- **Dentition & fins (`teeth.ts`, `fins.ts`)**: Two rows of teeth on each jaw plus dorsal, pectoral, pelvic, anal, and caudal fins using vertex-painted hide detail.
- **Per-pixel procedural skin (`skin.ts`)**: Evaluated from body coordinates so detail stays sharp up close — ragged grey-to-white countershading, broad/mid/fine noise mottling, scratches and bite scars, 5 gill slits with raised flaps, ampullary sensory pores, nostrils, dark eye rings, lip gum flush, and wet crimson interior mouth flesh.
- **GPU rig (`rig.ts`)**: Handles jaw drop, upper snout lift, upper-jaw protrusion, and a **lamnid swimming wave** where the anterior body stays stiff and lateral motion ramps steeply toward the tail. Matching TypeScript helpers position teeth, rolling eyes (black to white on bite), and world-space tracking points (`bitePt`, `snoutPt`, `tailPt`).

### 5. Hunting State Machine & Creatures

- **Shark AI (`src/shark/controller.ts`)**: A 9-mode finite state machine (`patrol`, `stalk`, `strike`, `breach`, `thrash`, `charge`, `veer`, `lunge`, `recover`). Angular velocity integrates heading and pitch smoothly with sideslip, banking roll, body curvature, and pectoral fin pitch derived from live turn rates. Strikes trigger brief slow motion (`0.28×`), damped camera shake, and a red vignette flash. Above `y = -1.4`, breaches go ballistic under gravity (`9.8 m/s²`). At night, fast swimming sheds bioluminescent cyan sparks from the tail.
- **Baitfish School (`src/creatures/school.ts`)**: 190 fish in one `THREE.InstancedMesh` with a per-instance `aPhase` vertex-shader tail wag. Steered with boids rules (cohesion, alignment, separation, homing) and active evasion away from the shark's snout-to-tail segment. Eaten fish respawn behind the school after a cooldown.
- **Seals (`src/creatures/seals.ts`)**: Up to 3 articulated surface seals with dappled coats, paddling flippers, inward boundary turns, and a panicked swim state when stalked.

### 6. Adaptive Quality Governor (`src/quality.ts`)

Designed to stay smooth on integrated graphics (e.g. an 8 GB laptop):

| Level | Max Pixel Budget | Shadow Map | Sun Shaft Sheets |
| :---: | :---: | :---: | :---: |
| `0` | 3.7M px | 1536×1536 | 4 |
| `1` | 2.6M px | 1536×1536 | 4 |
| `2` | 1.8M px | 1024×1024 | 3 |
| `3` | 1.2M px | 1024×1024 | 2 |
| `4` | 0.8M px | Off (soft blob fallback) | 1 |

After a 90-frame warm-up, the governor averages 45-frame windows: dropping a tier when frame times exceed `21 ms` (~48 fps) and cautiously climbing back after 14 consecutive smooth windows (`< 17.6 ms`). Pin a tier explicitly with `?quality=0` through `?quality=4`. Further benchmarks and design notes live in [docs/graphics-plan.md](docs/graphics-plan.md).

### 7. Responsive Framing & Accessibility

- **`src/layout.ts`** observes `#stage` with `ResizeObserver`, pulls the camera back on narrow/portrait screens, and scales the pixel budget, visibility distance, patrol/seal zones, and point-sprite sizes together.
- **Screen-reader live region**: `#live` (`aria-live="polite"`) announces seal placement and the 3-seal limit.
- **WebGL fallback**: Displays an inline message if WebGL context creation fails.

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
