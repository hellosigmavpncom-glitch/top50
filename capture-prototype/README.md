# Chromium canvas capture prototype

This folder is deliberately separate from the production renderer. It does not import or modify `render.js`, `stream.js`, the production dashboard server, or the RTMPS pipeline.

## What it tests

- Chromium renders a 1280x720 animated dashboard-like canvas.
- `HTMLCanvasElement.captureStream(10)` supplies a browser-native video track.
- `MediaRecorder` encodes that track as WebM/VP8 (or another supported WebM codec).
- Node saves the resulting WebM and reports frame/draw measurements plus sampled CPU/RSS for the Node + Chromium process tree.
- If `ffprobe` is installed, the runner also reports the recorded stream's dimensions, frame rate, duration and frame count.

This is a capture-method prototype, not yet a port of the real dashboard renderer. A successful test proves Chromium capture works in the target environment; it does not prove that the real dashboard's rendering workload will be faster.

## Requirements

- Node.js 20 or newer.
- The repository dependencies installed, including `playwright` and `pidusage`.
- A Playwright Chromium browser installed and runnable in the environment.
- Optional: `ffprobe` on PATH for output inspection.

If Playwright reports that its Chromium executable is missing, install the matching browser for the installed Playwright version with:

```sh
npx playwright install chromium
```

Some Linux hosts also require system libraries for Chromium. Do not change the production startup command to install or launch this prototype.

## Run

From the repository root:

```sh
node capture-prototype/run.js
```

Optional duration and frame-rate controls:

```sh
CAPTURE_SECONDS=20 CAPTURE_FPS=10 node capture-prototype/run.js
```

The default test is 15 seconds at 10 FPS. Output is written to:

```
capture-prototype/output/chromium-capture.webm
```

## Safety boundary

Run this only on a separate test deployment or local copy, not on the live production service. It launches an additional Chromium process and consumes CPU and memory. The prototype does not connect to YouTube, read channel credentials, start FFmpeg, or publish an RTMPS stream.

## Next stage

If this runs reliably, replace the synthetic canvas drawing in `index.html` with a browser-side implementation of the real dashboard, then repeat the benchmark under the same CPU/RAM limits as the current renderer. Only after that comparison should we consider a separate browser-to-FFmpeg streaming adapter.
