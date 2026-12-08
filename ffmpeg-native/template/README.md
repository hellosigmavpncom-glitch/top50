# Screenshot-derived FFmpeg template

This folder defines the first screenshot-based template pass for the 1280x720 FFmpeg dashboard.

## Build

Put the original 1672x941 dashboard reference image somewhere on disk, then run:

```bash
node ffmpeg-native/template/build-template.js --source /path/to/reference.png
```

Or set `DASHBOARD_REFERENCE_IMAGE`. The script writes:

- `generated/dashboard-template.png`: the reference resized to 1280x720 with Lanczos scaling.
- `generated/dashboard-mask.png`: a grayscale mask; white rectangles are dynamic regions to repaint with FFmpeg overlays.

The source screenshot is deliberately not fabricated or replaced with a mock. Supply the actual reference image to produce the pixel-faithful template.

## Coordinate map

See [mask-coordinates.json](./mask-coordinates.json). All rectangles use the final 1280x720 coordinate space. This is the initial mask map; tighten edges during visual calibration so panel borders, labels, glows and decorative artwork remain untouched.

The generator does not change the existing renderer or stream routes. It is a standalone first deliverable.
