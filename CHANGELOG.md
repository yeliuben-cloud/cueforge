# CueForge releases

## 0.6.0 · 2027-01-02

- Match two cue starts to correct linear drift. Preview extrapolation and changed pairings, then save a checked delivery copy.
- Add an interactive drift example and CLI parity tests including mixed track formats and exact millisecond rounding.

## 0.5.0 — 2027-01-01

- Preview and export plain two-line SRT on the reference clock, with a reversible language order and combined reading speed warnings.
- Require a complete match and block ambiguous markup or internal overlaps. Keep subtitle text out of reports.
- Add paired English and Chinese examples and matching CLI and browser paths.

## 0.4.0 — 2027-01-01

- Preview a playback speed change across nine integer and fractional rates. Compute a rational conversion, then optionally shift by integer milliseconds.
- Recheck pairing, reading speed, durations, gaps and overlaps before downloading a retimed SRT or WebVTT copy. Refuse timestamps that collapse a cue.
- Add `--rate FROM TO`, a three-cue example, tests for all 72 supported directed rate pairs and separate rate metadata in text-free reports.

## 0.3.0 — 2027-01-01

- Recheck an automatic or manual timing change before saving a copy. The original review and its filters stay intact.
- Report changed pairings by source line even when total pair counts are equal. Compare warning, error, drift, overlap and reading-speed metrics.
- Add `--preview-shift` and `--shift-ms` with summary, text-free JSON and metrics CSV output. The CLI never writes a subtitle copy.

## 0.2.0

- Compare two subtitle tracks from a terminal using the same parser, issue rules and matching algorithm as the browser.
- Filter the browser findings list by severity or issue type. The report still includes every finding.
- Added a mixed-language SRT and WebVTT exercise with expected results and CLI tests.

## 0.1.1

- Improved timing validation and preserved non-timestamp data during supported shifts.

## 0.1.0

- Added the offline two-track review and export tools.
