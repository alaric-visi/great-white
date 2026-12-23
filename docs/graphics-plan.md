# Graphics upgrade plan

Goal: a much more detailed scene that still runs smoothly on a computer with 8 GB of memory
and an integrated GPU.

## The approach

On an 8 GB machine the GPU shares system memory, so there are two limits: **memory** (textures
and render targets) and **fill rate** (how much work each pixel costs). Triangle count matters
far less. So detail is added where it is cheap, and the cost is taken out of the places where
it is expensive.

| Rule | In practice |
| --- | --- |
| Detail comes from maths, not files | Still no image or model downloads. One 512 px caustic tile and one 256 px noise tile are baked at start-up and shared by everything |
| Animate on the GPU | Kelp, shark skin and marine snow move in vertex shaders, so nothing is re-uploaded each frame |
| Draw many things in one call | Kelp blades, pebbles, corals and fish are instanced |
| No post-processing chain | Full-screen passes cost the most on integrated GPUs, so water colour is worked out in each material instead |
| Resolution gives way first | A governor lowers resolution, then shadows, when frames run long, and raises them again when there is room |

## What changes in the picture

1. **Water**: one shared water model colours everything by distance and depth, and replaces the
   CSS gradient so far objects melt into the background instead of standing out against it.
2. **Light**: caustics fall on the shark, rocks, kelp and seals as well as the sand, and a
   single shadow map gives real shadows.
3. **Kelp**: flat ribbons become giant kelp with stems, gas floats and hundreds of ruffled
   blades that glow when backlit.
4. **Rocks and seabed**: cracked, layered rock with algae, plus sand ripples, pebbles, sea grass,
   corals, urchins and starfish.
5. **Shark**: denser mesh, tapered fins, recessed gills, per-pixel countershading, scars and
   fine skin texture.
6. **Fish and seals**: proper body shapes, silver flanks, spotted fur, and a larger school.
7. **Surface and sun shafts**: finer ripples, a sharper window to the sky, and soft drifting shafts.

## What changes in the code

| Smell found | Where | Fix |
| --- | --- | --- |
| Long method (215 lines) and a large switch | `shark/controller.ts` `update` | One handler per mode, swim settings in a table, small named steps |
| Large module doing six jobs | `shark/model.ts` | Split into `shape`, `rig`, `skin`, `body`, `teeth` and `fins` |
| Long parameter lists (up to 12 numbers) | `ParticlePool.spawn`, `steer`, `pose` | Parameter objects |
| Duplicate code | Three point-sprite systems, five vertex-painting loops, repeated GLSL noise | Shared helpers |
| Per-frame CPU work | Kelp and shark rebuild and re-upload their normals every frame | Moved to the GPU |
| Hidden coupling | Scenery and behaviour share one random stream, so adding a rock changes how the shark swims | Separate seeded streams |

The controller is refactored first, on its own, and checked against the original frame by frame.

## Budget and result

Measured on an 8 GB M1 at full quality, stepping the original and the new version back to back.
Ranges are the medians of several runs; the top of the 1440p range is just after a hunt, with blood
and foam in the water.

| | Limit | Original | Now |
| --- | --- | --- | --- |
| Frame time at 1920 x 1080 | under 16.7 ms (60 fps) | 8.4 to 8.7 ms | 8.1 to 9.9 ms |
| Frame time at 2560 x 1440 | under 16.7 ms (60 fps) | 9.2 to 10.6 ms | 10.4 to 12.0 ms |
| Processor time per frame, updating the scene | no worse | 1.6 to 1.9 ms | 0.6 to 1.1 ms |
| Draw calls | under 150 | 63 | 36, or 60 with the shadow pass |
| Triangles | under 600,000 | 108,000 | 427,000, or 727,000 with the shadow pass |
| Texture and shadow memory added | under 25 MB | | about 20 MB |

The shadow pass runs every other frame, and those frames go over the triangle limit. The time they
take is well inside the frame budget, so the shadows of the kelp and fish were kept.

Only an 8 GB M1 has been tested. Slower graphics chips rely on the quality levels in
`src/quality.ts`, whose stepping was checked with simulated frame times, not on real hardware.
Add `?quality=0` (best) to `?quality=4` (fastest) to the address to hold one level.
