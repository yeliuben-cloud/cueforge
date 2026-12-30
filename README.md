# CueForge

CueForge is a dependency-free, local-first checker for comparing a reference subtitle track with a delivery track. It reads SRT and WebVTT in the browser, pairs cues monotonically by time overlap, and explains missing or extra cues, non-overlap, timing drift, overlaps, short or long display durations, and reading speed.

## Run

Open `index.html` directly, or serve this folder with any static HTTP server. No file leaves the browser. The `core.js` module also runs in Node.js and has no runtime dependencies.

```powershell
node --test test.cjs
python -m http.server 4173
```

## Workflow

1. Drop the reference subtitle and delivery subtitle into the two cards.
2. Set the drift and reading-speed thresholds for the project.
3. Review the timeline pairs and the evidence list.
4. Export a JSON or CSV report. The optional shift preview creates a new file and never overwrites the original.

The pairing is intentionally explainable. It uses monotonic nearest-time matching with overlap preference. It does not translate text, infer semantics, or make a legal or accessibility compliance claim. Thresholds are review settings and should be chosen for the target language and delivery specification.

## Design notes

CueForge fills a narrow gap between a full subtitle editor and a single-file linter. A large editor such as Subtitle Edit is excellent for authoring. A single-file linter can check local timing rules. CueForge is designed for the handoff moment when a reference and a translated or re-timed delivery file need an auditable comparison without uploading media or subtitles.
