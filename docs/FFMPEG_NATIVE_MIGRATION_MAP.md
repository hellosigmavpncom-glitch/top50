# FFmpeg-Native Live Streaming Architecture

**Status:** live streaming is FFmpeg-native; browser and Skia Canvas rendering have been retired.

## Live path

`server.js → stream.js → ffmpeg-native/renderer.js → one persistent FFmpeg process → YouTube RTMP(S)`

- Node collects channel data, validates stream configuration, prepares avatar/background assets, and updates FFmpeg textfiles.
- FFmpeg renders the 1280×720 dashboard with the native filter graph and encodes H.264 video plus AAC music.
- The live process reads updated textfiles through FFmpeg `drawtext` reloads. Numeric values update in place without a browser, Canvas renderer, per-frame RGBA generator, or `pipe:4`.
- The music playlist, stream status/progress, CPU diagnostics, authenticated `/api/stream/start` and `/api/stream/stop` controls remain in the existing service.

## Odometer behavior in this migration

Live digits are rendered directly by FFmpeg `drawtext` and refresh from textfiles. This removes the Skia-generated transparent frame overlay and its rawvideo pipe. This migration preserves live numeric updates and dashboard placement, but the smooth per-digit rolling transition is not included in this cut; it needs a separate FFmpeg-only animation implementation and benchmark.

## Retired components

- Root `render.js` Skia/worker renderer.
- `skia-canvas` runtime dependency and its lockfile entries.
- The live odometer Canvas renderer and transparent RGBA frame pump.
- The fourth FFmpeg input (`pipe:4`) used only for that overlay.

## Preserved components

- `ffmpeg-native/renderer.js` dashboard filter graph, text layout, generated backgrounds, avatars, preview and benchmarks.
- `stream.js` persistent FFmpeg lifecycle, H.264/AAC configuration, MP3 playlist, progress/CPU monitoring, local FLV diagnostics and cleanup.
- `server.js` data collection, authentication, health/stats/resource endpoints and stream controls.
- Existing dashboard resolution, colors, layout, typography, ticker and music assets.

## Validation gates

- [x] No production code imports `skia-canvas`.
- [x] Live FFmpeg arguments no longer declare rawvideo `pipe:4`.
- [x] Live numeric text is drawn by FFmpeg and uses reloadable textfiles.
- [x] Existing stream-control routes remain owned by `server.js`.
- [ ] Clean dependency install and Render deployment.
- [ ] Local FLV verification with live data changes and AAC audio.
- [ ] Sustained Render CPU/FPS measurement.
- [ ] FFmpeg-only rolling digit transition (separate follow-up).
