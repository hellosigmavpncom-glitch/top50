# FFmpeg-native dashboard prototype

This is an isolated renderer experiment. It does **not** replace or modify `render.js`, `stream.js`, or the current production routes.

## Why this is a different capture architecture

The existing renderer draws a complete 1280×720 frame in CanvasKit and exports raw RGBA pixels for every changed frame. This prototype instead asks FFmpeg's own filtergraph to generate the video frame. Node only updates small text files; FFmpeg's `drawtext` filter reloads those values while the video is running. There is no Canvas, browser, screenshot capture, or Node-side full-frame RGBA export in this path.

## Run a timed benchmark

From the repository root on a machine with FFmpeg built with `drawtext` and `libx264`:

```sh
node ffmpeg-native/renderer.js --seconds 60
```

The benchmark runs at a real-time 10 FPS input cadence and reports frames, achieved FPS, FFmpeg CPU usage (when the existing `pidusage` dependency is available), peak FFmpeg RSS, and FFmpeg-reported dropped/duplicated frames.

To write an MP4 instead:

```sh
node ffmpeg-native/renderer.js --seconds 60 --output /tmp/ffmpeg-native-prototype.mp4
```

## Supply live values

Pass a JSON file with any of the keys below. The file is reread every 250 ms and its values are atomically replaced for FFmpeg's `drawtext=textfile=...:reload=1` filters.

```json
{
  "lucanSubscribers": "50,548,463",
  "gainPerSecond": "+1.25",
  "remaining": "9,451,537",
  "estimate": "50,548,463",
  "hourly": "2,990",
  "daily": "90,880"
}
```

```sh
node ffmpeg-native/renderer.js --seconds 60 --data-file ./ffmpeg-native/live-data.json
```

## Current milestone and limitations

- Output is fixed at 1280×720 and 10 FPS.
- The frame is composed by FFmpeg filters, not a raster canvas.
- The screenshot's major dashboard regions are represented as an initial filtergraph layout.
- This is an architecture/throughput prototype, **not yet a pixel-perfect reproduction** of the supplied dashboard screenshot.
- The current graph marks are prototype values; live chart-history integration, avatar/logo image layers, exact neon effects, music, and RTMPS are intentionally not connected yet.
- Do not enable production streaming from this prototype. First run a sustained benchmark on the same Render CPU/memory quota and compare its actual frame timing and CPU/RSS against the existing renderer.

The prototype is intentionally standalone so a failed experiment cannot interrupt the current dashboard.
