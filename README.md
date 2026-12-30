# CueForge

Check a translated or retimed subtitle file against a reference before delivery. The Chinese-language interface runs locally in your browser. It works with two UTF-8 SRT or WebVTT files, even if their formats differ.

**[Download CueForge.html](https://github.com/yeliuben-cloud/cueforge/releases/download/v0.1.1/CueForge.html)** · [ZIP and checksums](https://github.com/yeliuben-cloud/cueforge/releases/tag/v0.1.1) · [中文说明](README.zh-CN.md)

Open the downloaded HTML in a modern browser. No installation, account or media upload is required. The app makes no network requests. To run the source version, open `index.html` with the JavaScript and CSS files beside it.

## Try the included sample

1. Click **载入示例**. With the default settings you should see 3 matched pairs, 1 error and 5 warnings. The last two delivery cues overlap.
2. Read the two bars on each row. Blue is the reference. Green or amber is the delivery. Each row has its own time scale. A positive start offset means the delivery cue begins later.
3. Choose **导出 JSON** or **导出 CSV** for a report. Both formats identify the source track and one-based line number. A missing caption points to the reference. No caption text or file names are included in reports.
4. Choose **预览平移** to preview a new copy shifted by the negative median start offset. In the sample, the first cue moves from 1.420 s to 0.720 s. Use **下载平移副本** to save it. A shift moves every delivery cue equally, so the overlap remains.

For real files, select or drop one file into each panel. Adjust the thresholds and click **开始检查**. A change to either input or any threshold invalidates the old results. Files and reports remain in memory until you reload or close the page.

## What gets checked

| Check | Default | How to read it |
| --- | ---: | --- |
| Pairing window | 1,500 ms | Absolute distance between cue midpoints, inclusive |
| Start offset | 500 ms | Warn if the absolute difference exceeds the limit |
| Reading speed | 20 characters/s | Counts Unicode code points after removing whitespace and simple markup |
| Delivery gap | 80 ms | Warn below the minimum. Set to zero to suppress gap warnings |
| Delivery duration | 700 to 8,000 ms | Warn outside this range, including on unpaired cues |
| Overlap | Any positive overlap | One finding per affected delivery start, citing the still-active cue ending latest |

Pairing is one-to-one and follows file order. It first maximizes the number of eligible pairs. Among those solutions it minimizes the sum of midpoint distances, weighting overlapping pairs at one quarter of their distance. Matching does not compare meaning. Inspect split or merged lines, different cuts and large timing offsets manually. Thresholds are adjustable review aids.

## What a shift preserves

Version 0.1.1 replaces only the start and end timestamp spans. It preserves the UTF-8 BOM, original line endings, cue identifiers, settings, comments, style and region blocks, and caption text. Parsing issues on either track disable shift previews. A shift that would cross zero, or that would leave embedded WebVTT timestamps behind, is refused. Reports are still available. Keep your originals and check the new copy against the media.

## Limits and verification

Each track can contain up to 10,000 cues and 8 MiB. Use timestamps with three fractional digits and a space on each side of the arrow. The parser checks timing and block structure. It does not validate every WebVTT setting, CSS rule, encoding or styling tag. Reading speed can differ from perceived character counts for emoji and combining marks. The [WebVTT specification](https://www.w3.org/TR/webvtt1/) describes the format in detail.

Node.js 20 or newer is sufficient for the developer commands. No package installation is needed.

```sh
node --test test.cjs regression.test.cjs
node build.cjs
```

The build writes `dist/CueForge.html` with embedded CSS, two pinned scripts and a policy that blocks network connections. The release ZIP also includes the source files and tests. Check downloaded files against `SHA256SUMS.txt` from the same release.
