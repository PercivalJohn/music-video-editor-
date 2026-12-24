# Pulsecut

Pulsecut is a small, local-first music-video editor that runs in a modern desktop browser. It provides a square preview, separate footage and music tracks, trim points, live audio controls, and a browser-rendered video export.

## Run it

Serve this folder from a local web server, or host it over HTTPS. Service workers and app installation require a secure context, so opening `index.html` directly from disk does not enable install or offline support. For example, run `python3 -m http.server` in this folder and open `http://localhost:8000` in a current browser.

In Chrome or Edge, choose **Install app** in Pulsecut or the browser menu. On iPhone and iPad, use the browser's **Add to Home Screen** action. After the first online visit, the app shell is available offline; media files and project edits remain local to the current browser session.

## Edit and export

1. Add a video, a photo, a music track, or combine footage and music using the Media panel. A photo stays on screen for the song duration, or 10 seconds when used by itself. Dragging a file onto its matching card also works.
2. Set music volume, original footage volume, the five-band equalizer, bass boost, and punch processing in Sound studio. Balanced, Vocal, Dance, and Power presets are available. A peak limiter protects the output from clipping.
3. Use the timeline scrubber and Start/End fields to preview and select the section to export.
4. Choose 1200 × 1200, 1080 × 1080, or 720 × 720, then export. The result downloads as a `.webm` file.

The export is rendered locally with Canvas, Web Audio, and MediaRecorder; media files are not uploaded. The video downloads when export finishes. On browsers that support file sharing, Share video opens the device's share sheet for compatible apps. This does not guarantee direct posting to every social platform; each app controls whether it accepts shared video files. The editor uses a center crop to fill its square canvas. Browser codec and memory limits vary, so large or long projects may work better at a lower resolution.
