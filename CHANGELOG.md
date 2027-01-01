# CueForge releases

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
