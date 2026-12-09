# FFmpeg-Native Live Streaming Migration Map

**Scope:** first migration step only. This document maps the current dependencies and responsibilities of the six requested files on `main`. It does not change runtime code, remove dependencies, or alter the dashboard.

**Inspected branch:** `main`  
**Inspection date:** 2026-12-09

## Executive summary

The application currently has two separate rendering paths:

1. **Existing live stream:** `server.js → stream.js → render.js worker → raw RGBA frames → FFmpeg → YouTube RTMPS`.
2. **FFmpeg-native preview/benchmark:** `server.js → ffmpeg-native/routes.js → ffmpeg-native/renderer.js → FFmpeg`.

The native path currently handles preview and benchmark generation. It is **not yet the live-stream producer**. The current live path still depends on Skia Canvas and a worker-thread frame-transfer protocol.

The migration must connect the native renderer to the existing stream lifecycle without losing the working controls, data updates, music playlist, status/diagnostics, or the finished dashboard appearance.

## Current dependency graph

```text
server.js
├── render.js
│   ├── skia-canvas
│   ├── worker_threads
│   ├── child_process (FFmpeg-related renderer/encoder work)
│   └── /api/renderer/* routes
│
├── stream.js
│   ├── worker created by render.js.createTransferWorker()
│   │   └── render.js worker renders Skia Canvas frames
│   ├── raw RGBA frame pipe → FFmpeg stdin
│   ├── music/ MP3 playlist + ffprobe
│   ├── YouTube RTMPS destination
│   └── optional pidusage
│
└── ffmpeg-native/routes.js
    ├── ffmpeg-native/renderer.js
    │   ├── Node built-ins
    │   ├── FFmpeg / FFprobe executables
    │   ├── @krizaka/fonts (Inter font files)
    │   ├── template/generated/dashboard-template.png
    │   └── /tmp data files, cached avatars and generated backgrounds
    └── preview + benchmark FFmpeg child processes

package.json
├── skia-canvas        ← currently required by render.js
├── @krizaka/fonts    ← used by the FFmpeg-native renderer font selection
├── express            ← server.js
├── dotenv             ← server.js
├── pidusage           ← optional in stream.js
└── @fontsource/inter  ← declared dependency; no direct use found in these six files
```

## File-by-file dependency map

### 1. `server.js` — application composition and control plane

**Decision: KEEP; adapt only the renderer wiring and obsolete diagnostics during later phases.**

Responsibilities observed:
- Loads environment variables with `dotenv`.
- Creates the Express application and owns the HTTP server.
- Fetches SCTools and FreeWebTools data and maintains Lucan/VYStats snapshots.
- Refreshes YouTube avatar URLs and serves avatar images.
- Builds the renderer data snapshot through `rendererData()`; adds the current music status from `liveStream.musicStatus()`.
- Owns stream-control authentication and same-origin checks.
- Calls `liveStream.start(renderer, () => rendererData())` and `liveStream.stop()`.
- Calls `liveStream.runRawFlvTest(renderer, () => rendererData(), ...)`.
- Attaches the Skia renderer routes with `renderer.attach(app, () => rendererData())`.
- Attaches native preview/benchmark routes with `ffmpegNative.attach(app, controlAuth, () => rendererData(), () => liveStream.status())`.
- Stops the stream and closes the renderer during shutdown.

Relevant current endpoints:
- `/api/stream/status`
- `/api/stream/start`
- `/api/stream/stop`
- `/api/stream/raw-flv-test`
- `/api/stream/raw-flv-test/download`
- `/api/resource-usage`
- `/api/stats`
- `/api/diagnostics`
- `/api/avatar/:key`
- `/api/diagnostics/skia-direct-buffer`
- `/api/diagnostics/skia-direct-buffer-benchmark`
- Renderer endpoints attached by `render.js`
- Native endpoints attached by `ffmpeg-native/routes.js`

Important coupling:
- `server.js` currently requires `render.js` at process startup and runs `node --check render.js` before loading it.
- The live stream API passes the entire `renderer` module to `stream.js`.
- The Skia diagnostic endpoints directly call `require("skia-canvas")`; these endpoints must be removed or replaced before the Skia package can be uninstalled.
- `image-host` and `index.html` are additional server dependencies outside the six-file scope and are not migration deletion targets.

Preserve:
- Data collection and snapshot shape.
- Authentication, start/stop endpoints and status responses.
- Avatar serving, health, stats and resource monitoring.
- Graceful shutdown and music status integration.

### 2. `stream.js` — live stream lifecycle, audio and frame pump

**Decision: REPLACE the frame-production integration; preserve the stream service contract and non-rendering responsibilities.**

Current responsibilities observed:
- Owns live-stream state, start/stop synchronization, status and diagnostics.
- Checks FFmpeg availability and validates the YouTube stream key/protocol.
- Loads the repository `music/` MP3 playlist, reads durations with FFprobe, builds an FFmpeg concat playlist and tracks playback progress.
- Builds the FFmpeg media arguments for H.264/AAC output to YouTube RTMP(S).
- Spawns and monitors the persistent FFmpeg streaming process.
- Creates a renderer worker through `renderer.createTransferWorker()`.
- Sends data/music updates to that worker, receives rendered RGBA frames and pumps those frames to FFmpeg stdin.
- Measures render, worker, scheduling, write and FFmpeg backpressure metrics.
- Supports local raw-FLV testing and downloadable test output.
- Optionally uses `pidusage` for process CPU diagnostics.

Current renderer coupling:
- The public start signature is `start(renderer, getData)`.
- The renderer object is currently required to expose `createTransferWorker()`.
- The worker protocol and raw-frame buffer handling are implemented in this file and the worker branch at the end of `render.js`.
- The stream's encoder description explicitly identifies the current path as Skia Canvas raw RGBA + worker-thread transfer + FFmpeg H.264/AAC.

Preserve when replacing the producer:
- `start`, `stop`, `status`, `musicStatus`, `runDiagnostics`, `runRawFlvTest`, `latestTestFile` unless a separately reviewed replacement is provided.
- YouTube key/protocol validation and secret redaction.
- FFmpeg process lifecycle, error handling, status transitions and graceful shutdown.
- Music playlist, audio input, AAC configuration and playback progress.
- Existing stream-control endpoint behavior and useful metrics.

Replace:
- `createTransferClient()` and its worker message protocol.
- Worker startup/ready handshake.
- Raw RGBA frame receive/transfer/write pump.
- Metrics that exist only to measure Skia rendering and worker transfer (replace with native FFmpeg frame/progress/CPU metrics rather than simply dropping observability).

### 3. `render.js` — current Skia renderer and worker implementation

**Decision: RETIRE only after the native live pipeline is proven and all attached routes have been migrated.**

Current responsibilities observed:
- Imports `Canvas`, `FontLibrary` and `loadImage` from `skia-canvas`.
- Uses Node `worker_threads` to create a `raw-rgba-transfer-renderer` worker.
- Draws the 1280×720 dashboard and exports raw RGBA frames.
- Provides detailed rendering and performance diagnostics.
- Contains raw-RGBA FFmpeg encoder helpers and renderer close/shutdown logic.
- Attaches preview, worker/encoder diagnostics and benchmark routes to Express.
- Contains the worker-side message handler that calls `renderRawFrameDetailed()` and returns frame buffers to the parent.

Exports currently present:
- `renderDashboard`
- `renderRawFrame`
- `renderRawFrameDetailed`
- `encoderStart`
- `encoderFrame`
- `encoderSyntheticFrame`
- `encoderStop`
- `attach`
- `close`
- `createTransferWorker`

Important coupling:
- `server.js` calls `renderer.attach()` and `renderer.close()`.
- `stream.js` calls `renderer.createTransferWorker()`.
- The renderer's `attach()` registers `/api/renderer/*` routes, so deleting this file also removes those endpoints.
- The renderer encoder helpers are exported, but the current stream's external renderer integration is specifically the worker factory. Audit route/helper use before removing any exports.

Retirement gate:
- No production import of `render.js`.
- No active stream or test path requires its worker or raw-RGBA methods.
- Required preview/diagnostic endpoints have native equivalents or have been deliberately retired.
- Shutdown no longer calls `renderer.close()`.
- A clean install/start succeeds after `skia-canvas` is removed.

### 4. `ffmpeg-native/renderer.js` — native dashboard drawing/filter generation

**Decision: KEEP; extend for continuous live updates. Do not redesign the dashboard.**

Current responsibilities observed:
- Uses Node built-ins and FFmpeg/FFprobe child processes; it does not import Skia, Canvas, Playwright or Puppeteer.
- Selects regular/bold/symbol fonts, including Inter files supplied by `@krizaka/fonts`.
- Builds the dashboard background, panel surfaces, avatar composition and odometer sprite composition.
- Writes changing text values to temporary text files and builds an FFmpeg filter graph using `drawtext`, `drawbox` and related filters.
- Uses `reload=1` on applicable drawtext inputs to allow text-file refresh.
- Exposes a CLI that can run a finite FFmpeg render/benchmark to a file or null output.

Exports currently present:
- `buildFilter`
- `ensureBackground`
- `composeBackground`
- `writeData`
- `run`
- `BG_FILE`
- `BG_VERSION`

Current limitation for live migration:
- This module does **not** currently expose a live stream start/stop interface.
- Its CLI starts a finite FFmpeg render; it is not the persistent YouTube RTMP(S) pipeline.
- The current generated background/odometer composition is produced as an image. `writeData()` updates text files, but that alone does not prove that the odometer background composition is refreshed for every live subscriber update.
- The CLI currently uses `-an`; music/audio integration remains the responsibility of the streaming layer until deliberately integrated.

Required native live capabilities to design:
- A stable way to create/update the dashboard's native assets and data files.
- Correct refresh behavior for subscriber odometer digits and rolling animation.
- A reusable filter/input specification suitable for a persistent FFmpeg process.
- A clean interface for the stream controller to obtain current data and avatar assets.
- Explicit lifecycle/cleanup behavior for generated files and FFmpeg processes.

### 5. `ffmpeg-native/routes.js` — native preview and benchmark HTTP adapter

**Decision: KEEP; extend diagnostics for the native live path.**

Current responsibilities observed:
- Imports `./renderer` and spawns the native renderer/FFmpeg for preview and benchmark requests.
- Converts the server snapshot into the renderer's dashboard data shape through `dashboardData(snapshot)`.
- Caches permitted YouTube avatar images in the OS temporary directory.
- Exposes:
  - `/api/ffmpeg-native/calibrate`
  - `/api/ffmpeg-native/preview.png`
  - `/api/ffmpeg-native/benchmark`
- Uses the stream status callback to prevent the CPU benchmark from running while a live stream is active/starting.

Important coupling:
- `server.js` calls `ffmpegNative.attach(app, controlAuth, getData, getStreamStatus)`.
- `routes.js` depends on the current native renderer CLI contract and the dashboard snapshot callback.
- It is not currently the live-stream controller.

Preserve:
- Dashboard data mapping, avatar caching, preview and benchmark functionality.
- The guard preventing a CPU benchmark from competing with a live stream.

Later additions:
- Native live-pipeline diagnostics may be added here, but stream start/stop should remain behind the existing authenticated stream-control API unless intentionally redesigned.

### 6. `package.json` — runtime dependencies

**Decision: KEEP for the first migration step; remove Skia only at the final retirement gate.**

Current dependencies:
- `express` — application server.
- `dotenv` — environment configuration.
- `skia-canvas` — currently required by `render.js`; also required by the Skia diagnostic endpoints in `server.js`.
- `pidusage` — optional process metrics in `stream.js`.
- `@krizaka/fonts` — native renderer font files.
- `@fontsource/inter` — declared dependency; no direct import was found in the six inspected files.

External runtime executables/configuration:
- FFmpeg and FFprobe are external binaries, selected through `FFMPEG_PATH` / `FFPROBE_PATH` or current defaults.
- YouTube stream configuration is provided by `YOUTUBE_STREAM_KEY` and `YOUTUBE_PROTOCOL`.

Do not remove `skia-canvas` while `server.js` or `render.js` still imports it.

## Endpoint ownership map

| Endpoint group | Current owner | Migration treatment |
|---|---|---|
| `/api/stream/*` | `server.js` + `stream.js` | Preserve public paths and behavior while swapping the internal producer. |
| `/api/renderer/*` | `render.js` via `renderer.attach()` | Replace with native equivalents or explicitly retire after checking consumers. |
| `/api/ffmpeg-native/*` | `ffmpeg-native/routes.js` | Keep; add native live diagnostics if needed. |
| `/api/diagnostics/skia-*` | `server.js` | Remove only when Skia is fully retired; replace with relevant native diagnostics. |
| `/api/stats`, `/api/diagnostics`, `/api/avatar/*`, `/api/resource-usage`, `/healthz` | `server.js` | Preserve. |

## Migration classification

### Keep
- `server.js` data collection, API/control plane, auth, avatar handling and shutdown orchestration.
- `stream.js` stream lifecycle, YouTube output, audio playlist, status, errors and useful diagnostics.
- `ffmpeg-native/renderer.js` dashboard visual/filter implementation.
- `ffmpeg-native/routes.js` native preview, data mapping, avatar cache and benchmark.
- `package.json` dependencies needed by the above until their use is removed.

### Replace or adapt
- The renderer argument/interface passed from `server.js` to `liveStream.start()`.
- The Skia worker producer and raw-RGBA pump in `stream.js`.
- The `render.js` worker/Skia implementation with a native FFmpeg streaming interface.
- Native renderer CLI/finite-render entry point with reusable live-process setup and dynamic odometer updates.
- Skia-specific diagnostics and Skia-specific renderer endpoints.

### Delete last — not in this first commit
- `render.js`, after all imports, route attachments, shutdown calls and stream dependencies are removed.
- `skia-canvas` from `package.json`, after a clean install and startup without it succeeds.
- Skia-only endpoints, worker protocol, direct RGBA transfer code and metrics that have no remaining callers.

## Recommended migration sequence

1. **This commit — dependency map only.** No runtime changes.
2. Design and implement the native renderer's live interface, including dynamic odometer updates and cleanup.
3. Adapt the stream service to use one persistent FFmpeg process with the existing music/audio and YouTube output behavior.
4. Keep old and new paths isolated while testing local FLV output, sustained target FPS, live data changes, audio continuity, shutdown, CPU and memory.
5. Switch the existing authenticated `/api/stream/start` and `/api/stream/stop` endpoints to the native path.
6. Verify preview/diagnostics, Render startup, local FLV and a controlled YouTube test.
7. Remove the Skia worker path, old renderer routes/diagnostics and `skia-canvas` only after all retirement gates pass.

## Acceptance checklist before deleting Skia

- [ ] Existing stream-control routes and authentication still work.
- [ ] Data refreshes continue at the existing cadence and reach the native renderer.
- [ ] Subscriber total and gain-per-second update live; rolling odometer animation is preserved.
- [ ] Remaining-subscriber value and goal percentage update correctly.
- [ ] Avatars and all static dashboard elements match the approved appearance.
- [ ] Music playlist transitions correctly and AAC audio reaches the output.
- [ ] FFmpeg sustains the agreed frame-rate target without an unbounded queue.
- [ ] Start, stop, unexpected FFmpeg exit and application shutdown are handled.
- [ ] Status, CPU, memory and FPS diagnostics remain useful.
- [ ] Local FLV output is validated before YouTube RTMP(S) testing.
- [ ] No runtime import, endpoint, test or startup check requires `render.js` or `skia-canvas`.
- [ ] A clean dependency install and Render deployment succeed after final removal.

## Scope of this first commit

This change adds this documentation file only. It does not modify the six runtime files, change dashboard visuals, change endpoints, alter dependencies, start a stream, or delete any code.
