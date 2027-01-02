# CueForge

Check a translated or retimed subtitle file against a reference before delivery. The Chinese-language interface runs locally in your browser. It works with two UTF-8 SRT or WebVTT files, even if their formats differ.

**[Download CueForge.html](https://github.com/yeliuben-cloud/cueforge/releases/download/v0.6.0/CueForge.html)** · [ZIP and checksums](https://github.com/yeliuben-cloud/cueforge/releases/tag/v0.6.0) · [中文说明](README.zh-CN.md)

Open the downloaded HTML in a modern browser. No installation, account or media upload is required. The app makes no network requests. To run the source version, open `index.html` with the JavaScript and CSS files beside it.

## Try the included sample

1. Click **载入示例**. With the default settings you should see 3 matched pairs, 1 error and 5 warnings. The last two delivery cues overlap.
2. Read the two bars on each row. Blue is the reference. Green or amber is the delivery. Each row has its own time scale. A positive start offset means the delivery cue begins later.
3. Choose **导出 JSON** or **导出 CSV** for a report. Both formats identify the source track and one-based line number. A missing caption points to the reference. No caption text or file names are included in reports.
4. Choose **时间轴校准** to preview a new copy shifted by the negative median start offset. In the sample, the first cue moves from 1.420 s to 0.720 s. Use **下载平移副本** to save it. A shift moves every delivery cue equally, so the overlap remains.

For real files, select or drop one file into each panel. Adjust the thresholds and click **开始检查**. A change to either input or any threshold invalidates the old results. Files and reports remain in memory until you reload or close the page.

## Make a two-line subtitle file

Choose **试用双语示例**, then **交付轨放上面** to try Chinese above English. Under **合成双语 SRT**, check the first three pairs and the count exceeding the combined reading speed limit. Download **下载双语字幕**. Check every pair against the video and translation before delivery.

```sh
node cli.cjs --format bilingual --delivery-first examples/dual-en.srt examples/dual-zh.vtt > new-bilingual.srt
```

This explicit output contains both texts. Use a fresh path. The tool numbers cues from 1 on the original reference clock. It trims each source line, joins lines with one space, and writes UTF-8 with LF. It omits identifiers, position settings, headers and comments. It neither translates speech nor applies the shift preview.

Both tracks must parse cleanly, with no internal overlaps. Every cue needs one partner in order, some time in common and a start offset within `--max-drift`. Plain text only. Angle brackets, markup, entities, some control codes and subtitle escapes block export. The combined file must fit 8 MiB. A failed check exits 1 with empty stdout. Speed uses both lines over the reference duration. `--strict` also blocks input warnings and combined speed warnings. Keep rate and shift options separate.

## Find the overlap first

In **问题明细**, choose **仅错误** to isolate errors or select a specific finding such as **交付字幕重叠**. The filter applies to the whole list, including rows beyond the first 100. Totals, file shifts, CSV and JSON still cover the full review.

## Check two tracks from a terminal

Unpack the ZIP and open the directory containing `cli.cjs` in a terminal with Node.js 20 or newer. The [SRT reference](examples/reference.srt) and [WebVTT delivery](examples/delivery.vtt) are a short translation exercise.

```sh
node cli.cjs examples/reference.srt examples/delivery.vtt
node cli.cjs --format json examples/reference.srt examples/delivery.vtt > review.json
node cli.cjs --strict --max-drift 250 --format csv examples/reference.srt examples/reference.srt
node cli.cjs --help
```

The first two examples intentionally exit **1**. Three pairs have a median start offset of +700 ms. The delivery cue at line 15 overlaps the one at line 11 by 100 ms. Expect one error and five warnings. Comparing the reference against itself exits 0.

| Exit | Meaning |
| ---: | --- |
| 0 | No errors. Warnings are allowed unless `--strict` is set. |
| 1 | Errors or strict-mode warnings. The report is still written. |
| 2 | Invalid arguments, unreadable input, invalid UTF-8 or a resource limit. No report is written. |

Pass the reference first. One track may be `-` for stdin. The CLI accepts `--max-drift` and `--min-gap` in milliseconds and `--max-cps` in characters per second. Summary, JSON and CSV reports omit filenames and caption text. Use a new output filename so shell redirection cannot truncate a source file. Use the browser to download an edited copy.

## Check a proposed shift before delivery

Choose **时间轴校准** to re-parse a temporary copy, pair the two tracks again and compare the metrics. Enter a signed number of milliseconds and choose **重新预览** to test another offset. A negative value moves cues earlier. **恢复建议** returns to the negative rounded median. Each preview starts from the original delivery, even after several edits.

```sh
node cli.cjs examples/reference.srt examples/delivery.vtt --preview-shift
node cli.cjs examples/reference.srt examples/delivery.vtt --shift-ms -700 --format json
node cli.cjs examples/reference.srt examples/delivery.vtt --shift-ms 2000 --format csv
```

The mixed SRT/WebVTT example moves the delivery 700 ms earlier.

| Metric | Before | After |
| --- | ---: | ---: |
| Pairs | 3 | 3 |
| Median offset | +700 ms | 0 ms |
| P90 absolute offset | 940 ms | 536 ms |
| Errors / warnings | 1 / 5 | 1 / 4 |
| Overlaps in the delivery | 1 | 1 |

**One pairing changed even though the count stayed at three.** Reference line 9 moves from delivery line 11 to line 15. Check this against the video. An overall shift cannot remove an overlap within the same track.

Shift preview mode prints the comparison only. JSON contains both sets of measurements, thresholds, alerts and `pairChanges` with original block line numbers. CSV contains one row per metric and aggregate pair changes. Neither includes filenames, cue text or identifiers. In the browser, **导出复查 JSON** and **下载平移副本** are separate actions. The original review stays visible beneath the preview.

A shift preview exits 1 for a blocked shift or errors in either scan. With `--strict`, warnings in either scan and preview alerts also trigger 1. Invalid CLI arguments still exit 2. If no pairs exist or the suggestion is zero, use a known manual offset to test a nonzero shift. Manual values override the automatic estimate, including when both flags are supplied. Formatting problems, inline WebVTT timestamps and times below zero still block the copy.

## Correct a steadily growing delay

Choose **试用校准示例**. The [delivery](examples/drift.vtt) initially trails the [reference](examples/reference.srt) by 300 ms. At cue 3 the delay has grown to 600 ms. Matching those two starts corrects the middle cue too, taking the median offset from 450 ms to zero.

```sh
node cli.cjs examples/reference.srt examples/drift.vtt --anchors 1:1 3:3 --format json
node cli.cjs examples/reference.srt examples/drift.vtt --anchors 1:1 3:3 --format aligned > aligned.vtt
```

In **时间轴校准 → 两点校准**, enter two `delivery:reference` pairs. Count from 1 in file order, ignoring the displayed IDs. Both positions and start times must increase. Check that each pair represents the same spoken moment. Choose **重新预览**, inspect the new pairings and use **下载校准副本**. This mode works independently of a fixed shift or frame-rate conversion.

The line through the two starts applies to every endpoint. Times use integer fractions with one rounding to the nearest millisecond, half up. `outside` counts cues extending beyond either anchor, including the tail of the last one. Review the ends. A single line cannot repair cuts or missing scenes.

`--format aligned` includes the delivery dialogue and preserves its source format. Use a fresh output name. The copy is blocked if the transform fails, any duration collapses or errors remain. Under `--strict`, earlier errors, warnings in either scan or alerts also block the CLI copy. The JSON and CSV previews omit dialogue.

## Change playback speed for the same frames

Use this when the same sequence of frames plays at a different rate. A video re-encoded at a different frame rate with unchanged running time needs no such conversion. Check the actual cut and its duration first.

Load [clock-25.srt](examples/clock-25.srt) as the reference and [clock-24.vtt](examples/clock-24.vtt) as the delivery. Click **开始检查 → 时间轴校准**, enable **换算帧率** and select 24 → 25. Leave the shift empty and choose **重新预览**. The median start offset goes from +1,000 ms to 0. The last end moves from 32.500 s to 31.200 s. Review reading speed and pair changes, then use **下载变速副本** to save a copy.

```sh
node cli.cjs examples/clock-25.srt examples/clock-24.vtt --rate 24 25
node cli.cjs examples/clock-25.srt examples/clock-24.vtt --rate 24 25 --shift-ms 100 --format json
```

Choose two different rates from `24000/1001`, `24`, `25`, `30000/1001`, `30`, `48`, `50`, `60000/1001` and `60`. Each original timestamp is multiplied by the source rate divided by the destination rate, rounded once to the nearest millisecond with ties up, then shifted by the optional integer offset. With `--rate` the default offset is zero. Omit `--preview-shift`. The CLI prints the comparison only.

The preview refuses negative timestamps, collapsed durations and embedded WebVTT timestamps. The JSON report uses `cueforge-rate/1`, records the exact ratio and includes the first start and last end before and after conversion. Timing metadata outside the cue boundaries remains as supplied. Check any external media clock mappings independently.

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

CueForge replaces only the start and end timestamp spans. It preserves the UTF-8 BOM, original line endings, cue identifiers, settings, comments, style and region blocks, and caption text. Parsing issues on either track disable shift previews. A shift that would cross zero, or that would leave embedded WebVTT timestamps behind, is refused. Reports are still available. Keep your originals and check the new copy against the media.

## Limits and verification

Each track can contain up to 10,000 cues and 8 MiB. Use timestamps with three fractional digits and a space on each side of the arrow. The parser checks timing and block structure. It does not validate every WebVTT setting, CSS rule, encoding or styling tag. Reading speed can differ from perceived character counts for emoji and combining marks. The [WebVTT specification](https://www.w3.org/TR/webvtt1/) describes the format in detail.

Node.js 20 or newer is sufficient for the developer commands. No package installation is needed.

```sh
node --test test.cjs regression.test.cjs cli.test.cjs shift.test.cjs rate.test.cjs bilingual.test.cjs anchors.test.cjs
node build.cjs
```

The build writes `dist/CueForge.html` with embedded CSS, two pinned scripts and a policy that blocks network connections. The release ZIP also includes the source files and tests. Check downloaded files against `SHA256SUMS.txt` from the same release.
