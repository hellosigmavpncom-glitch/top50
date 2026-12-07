# FFmpeg-native dashboard renderer

## Project direction

**The target architecture is a dashboard generated directly by FFmpeg.** This is the primary renderer direction for the Lucan/VYStats live dashboard—not another Canvas backend, browser screenshot pipeline, or CDP capture experiment.

The supplied dashboard screenshot is the visual source of truth. The target output is 1280×720 at a stable 10 FPS, preserving the existing layout, typography, neon styling, charts, profile/channel panels, source table, and footer.

## Architecture goal

- FFmpeg owns video-frame generation and encoding.
- FFmpeg filtergraphs compose the static background, panels, borders, gradients/glows, text, bars, and other supported visual elements.
- Static artwork is generated or loaded once and reused; it is not redrawn by Node for every frame.
- Node fetches provider statistics, maintains chart history and live values, and updates small data inputs consumed by FFmpeg.
- Dynamic text uses FFmpeg drawtext with reloadable text files where suitable.
- Changing chart data updates only the chart layer/input when necessary; it must not require a Node-side full-frame Canvas render or RGBA export.
- FFmpeg output feeds the benchmark and, only after validation, the streaming pipeline.

## Explicitly out of scope as the target renderer

Do not continue treating these as the next production-renderer direction:
- CDP / Chromium screenshot capture.
- Browser-based frame capture.
- CanvasKit / WASM Canvas rendering.
- Skia Canvas or skia-canvas backend swaps.
- Repeated micro-optimizations to the existing Canvas renderer as the main path forward.

The existing renderer remains available as a baseline and fallback during development. Do not delete or replace its production files until the FFmpeg-native implementation passes the acceptance tests.

## Acceptance criteria

1. Reproduce the supplied dashboard composition at 1280×720 without redesigning it.
2. Generate video frames inside FFmpeg; no browser screenshots, Canvas rasterization, or Node-side full-frame RGBA exports in the FFmpeg-native path.
3. Connect real dashboard data from the existing providers and preserve existing live-value semantics.
4. Run a sustained benchmark on the same Render CPU and memory limits as the current service.
5. Report achieved FPS, frame timing, dropped/duplicated frames, FFmpeg CPU, process/container memory, and stability over the full test.
6. Require stable 10 FPS with measurable CPU and memory headroom before considering live RTMPS.
7. Keep the current production renderer untouched until the new path passes those checks.

## Current implementation status

The FFmpeg-native renderer and hosted preview/benchmark routes are integrated into the default `main` branch. The original Canvas renderer and stream pipeline remain available and unchanged as the production baseline.

The preview reads the existing live provider snapshot, uses the already-translated channel description from the main server, and fetches/caches the original YouTube channel avatar URLs. Numeric growth rates are normalized to exactly three decimal places. The 1280×720 layout includes the profile cards, three metric cards, trend chart, growth bars, progress treatment, data-source table, and footer.

The preview is an iterative FFmpeg recreation, not a claim of pixel-perfect matching. Runtime verification must be performed after deployment.

## Hosted preview and benchmark

- Preview PNG: `/api/ffmpeg-native/preview.png`
- Sustained benchmark: `/api/ffmpeg-native/benchmark?seconds=60` (requires the existing stream-control authentication and a stopped stream).

## Local benchmark

From the repository root, with FFmpeg built with drawtext and libx264:

    node ffmpeg-native/renderer.js --seconds 60

To write an MP4:

    node ffmpeg-native/renderer.js --seconds 60 --output /tmp/ffmpeg-native-dashboard.mp4

To supply dynamic values from JSON:

    node ffmpeg-native/renderer.js --seconds 60 --data-file ./ffmpeg-native/live-data.json

The data file is reread periodically. Text inputs are atomically replaced only when their values change, avoiding repeated disk writes. The static dashboard background is cached in the OS temporary directory and reused across preview and benchmark runs.

## Next implementation milestones

1. Complete the screenshot-matched FFmpeg filtergraph and artwork/layer composition.
2. Generate a PNG preview from the exact FFmpeg composition so the visual result can be inspected.
3. Add a dedicated preview route and sustained benchmark route, isolated from production routes.
4. Connect live provider data and chart history through Node-managed inputs.
5. Benchmark on the same Render resource limits; tune only from measured FFmpeg filter/encoding bottlenecks.
6. Integrate RTMPS only after the sustained benchmark meets the acceptance criteria.

**The goal is direct FFmpeg frame generation.** The other capture/rendering approaches are no longer the direction for this project.

### Reference-image recreation update

The FFmpeg composition now uses the supplied 16:9 reference geometry: compact profile column, three tall metric panels, and a full-width source table. Neon panel strokes, chart decorations, source-table dividers, and the remaining-progress capsule are rasterized into the versioned static background cache. Long live values use width-based font sizing; the filtergraph string is cached until data changes, and unchanged text files are not rewritten. The current pass recreates the layout and visual treatment with FFmpeg primitives; it does not yet include the reference's photographic Lucan portrait or exact VYStats logo artwork.
