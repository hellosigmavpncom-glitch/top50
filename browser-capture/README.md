# Browser canvas capture experiment

This is an isolated feasibility probe for the alternative capture path. It does not change the live stream or the existing renderer.

## What this first test checks

- Launches the existing Playwright Chromium runtime in headless mode.
- Loads the repository's installed CanvasKit WASM in Chromium.
- Draws directly to an HTML canvas using CanvasKit's browser surface.
- Captures that HTML canvas with `HTMLCanvasElement.captureStream(10)`.
- Records a short WebM sample with `MediaRecorder` and reports whether actual video chunks were produced.

The probe intentionally uses a simple moving test pattern. It does **not** claim that the dashboard renderer has been ported yet.

## Run on the existing Render service

After this branch is deployed to the existing service, authenticate to the existing stream-control API and request:

`GET /api/browser-capture/probe`

The endpoint uses the existing `STREAM_CONTROL_TOKEN` authorization middleware. It runs only when requested and does not start, stop, or modify the live stream.

## Next implementation stage

Only after this probe passes do we port the existing `render.js` drawing path to a browser-compatible module. That module must preserve the dashboard drawing functions and data contract, render directly into the browser's CanvasKit surface, and hand that same HTML canvas to `captureStream()`. No Node-to-browser RGBA frame-copy bridge is part of the target architecture.

The current Node renderer remains the production renderer until the browser path is independently verified for visual parity, CPU/RAM use, stable 10 FPS capture, and FFmpeg compatibility.
