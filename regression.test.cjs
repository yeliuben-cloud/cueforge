"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("./core.js");
const cue = (id, a, b, text = "Example") =>
  [id, C.formatTime(a) + " --> " + C.formatTime(b), text, "", ""].join("\n");
const one = cue(1, 1000, 2000);
const check = (a, b, opts) => C.analyze(C.parse(a), C.parse(b), opts);
const flagged = (result, code) => result.findings.filter(f => f.code === code);
const vtt = "\uFEFFWEBVTT - Studio\r\nKind: captions\r\nLanguage: en\r\n\r\n" +
  "NOTE keep this\r\n00:01.000 is a note\r\n\r\n" +
  "STYLE\r\n::cue { color: green }\r\n\r\nREGION\r\nid:top\r\n\r\n" +
  "7\r\n00:01.000 \t-->  00:02.000  align:start region:top\r\n<i>OK</i>\r\n" +
  "second line\r\n\r\nalpha\n00:00:04.000 --> 00:00:06.000\nHello";

test("empty or malformed files can never yield a clean report", () => {
  for (const input of ["", " ", "text", "1\n00:xx --> 00:02.000\nNope", "WEBVTT\n\nNOTE only"]) {
    const r = check(input, input);
    assert.ok(r.stats.errors >= 2);
    assert.deepEqual(new Set(r.findings.map(f => f.track)), new Set(["reference", "delivery"]));
    assert.equal(r.stats.paired, 0);
    assert.throws(() => C.serialize(C.parse(input), 1));
  }
});

test("a broken block after a valid cue keeps its source location and prevents a partial export", () => {
  const bad = one + "2\n00:xx --> 00:00:06,000\nBroken";
  const r = check(one, bad);
  const f = r.findings.find(item => item.severity === "error");
  assert.equal(f.track, "delivery");
  assert.equal(f.line, 6);
  assert.throws(() => C.serialize(C.parse(bad), 250), /invalid-track/);
  assert.equal(r.stats.paired, 1);
});

test("missing separators, empty captions, invalid clocks and non-positive durations fail", () => {
  assert.equal(flagged(check(one, one.replace("Example", "E\0xample")), "ENCODING")[0].line, 3);
  for (const bad of [one.trimEnd() + "\n" + cue(2, 3000, 4000), cue(1, 1000, 2000, ""),
    cue(1, 1000, 2000, "<i></i>"), cue(1, 2000, 1000), cue(1, 2000, 2000),
    one.replace("01,000", "61,000"), one.replace("-->", "--> -->"), one.replace("Example", "a\0b"),
    one.replace("00:00:01", "9".repeat(350) + ":00:01")]) {
    assert.ok(check(one, bad).stats.errors > 0, bad);
    assert.throws(() => C.serialize(C.parse(bad), 10));
  }
});

test("WebVTT shift touches only real cue timestamps, even with mixed EOL and no final newline", () => {
  const t = C.parse(vtt);
  assert.deepEqual(t.errors, []);
  assert.equal(t.cues.length, 2);
  assert.equal(t.cues[0].id, "7");
  assert.equal(C.serialize(t), vtt);
  const expected = vtt.replace("00:01.000 \t", "00:01.125 \t").replace("02.000", "02.125")
    .replace("04.000", "04.125").replace("06.000", "06.125");
  assert.equal(C.serialize(t, 125), expected);
  assert.equal(C.serialize(C.parse(expected), -125), vtt);
  assert.equal(t.cues[0].start, 1000);
});

test("SRT indices, positions, line endings and UTF-8 BOM survive a shift", () => {
  const s = "\uFEFF004\r00:00:01,000 --> 00:00:02,000 X1:5 X2:7\r字幕 01,000\r";
  assert.equal(C.serialize(C.parse(s), 20), s.replace("01,000 --> 00:00:02,000", "01,020 --> 00:00:02,020"));
});

test("negative timestamps, unsafe shifts and unsupported inline WebVTT times are guarded", () => {
  assert.throws(() => C.serialize(C.parse(one), -1001), /negative-time/);
  assert.match(C.serialize(C.parse(one), -1000), /00:00:00,000 --> 00:00:01,000/);
  for (const shift of [NaN, Infinity, 0.1, Number.MAX_SAFE_INTEGER]) assert.throws(() => C.serialize(C.parse(one), shift));
  const inline = "WEBVTT\n\n00:01.000 --> 00:03.000\nA <00:02.000>B";
  assert.equal(C.serialize(C.parse(inline), 0), inline);
  assert.throws(() => C.serialize(C.parse(inline), 100), /inline-time/);
});

test("short WebVTT clocks gain hours as needed", () => {
  const t = C.parse("WEBVTT\n\n59:59.500 --> 01:00:00.500\nA");
  assert.match(C.serialize(t, 500), /01:00:00.000 --> 01:00:01.000/);
});

test("minimum gap is configurable, inclusive at the limit and respects zero", () => {
  const seq = one + cue(2, 2020, 3300);
  assert.equal(flagged(check(seq, seq, { minGap: 80 }), "GAP")[0].value, 20);
  for (const minGap of [0, 10, 20]) assert.equal(flagged(check(seq, seq, { minGap }), "GAP").length, 0);
  assert.equal(flagged(check(seq, seq), "OVERLAP").length, 0);
});

test("long-running cues catch nested overlaps and source order is checked separately", () => {
  const nested = cue(1, 0, 7000) + cue(2, 1000, 2400) + cue(3, 3500, 4500);
  assert.equal(flagged(check(nested, nested), "OVERLAP").length, 2);
  const o = check(one, cue(2, 3000, 4000) + one);
  assert.equal(flagged(o, "ORDER").length, 1);
  assert.equal(flagged(o, "OVERLAP").length, 0);
});

test("one-to-one pairing cannot cross and retains the exact partner after a missing cue", () => {
  const p = check(cue(1, 1900, 2800) + cue(2, 2500, 3400), cue(1, 1000, 1900) + cue(2, 1900, 2800));
  assert.deepEqual(p.rows.filter(r => r.candidate).map(r => r.candidate.id), ["1", "2"]);
  const q = check(one + cue(2, 2100, 3100), cue(2, 2100, 3100));
  assert.equal(q.rows.find(r => r.candidate).reference.id, "2");
  assert.equal(flagged(q, "MISSING")[0].track, "reference");
  assert.equal(check(one, cue(2, 1010, 2010), { pairTolerance: 0 }).stats.paired, 0);
});

test("extra cues get duration and speed checks, supplementary characters count once", () => {
  const r = check(one, cue(1, 1000, 2000, "OK") + cue(2, 6000, 6500, "<i>𠮷😀</i>"), { maxCps: 4 });
  for (const key of ["SHORT", "EXTRA"]) assert.equal(flagged(r, key).length, 1);
  assert.equal(flagged(r, "CPS").length, 0);
  assert.equal(flagged(check(one, cue(1, 1000, 2000, "𠮷 😀 A"), { maxCps: 2 }), "CPS")[0].value, 3);
});

test("invalid thresholds throw instead of silently disabling checks", () => {
  for (const opts of [{ maxCps: NaN }, { maxCps: 0 }, { minGap: -1 }, { maxDrift: Infinity },
    { pairTolerance: -2 }, { minDuration: 9000, maxDuration: 1000 }])
    assert.throws(() => check(one, one, opts), /threshold/);
});

test("JSON and CSV identify track and line without exporting captions or file names", () => {
  const r = C.analyze(C.parse(one + cue(2, 5000, 6000, "SECRET"), "SECRET.srt"),
    C.parse(cue(1, 1600, 2600, "=SECRET"), "SECRET2.srt"));
  for (const value of [C.report(r), C.csv(r)]) {
    assert.doesNotMatch(value, /SECRET/);
    assert.match(value, /reference/);
    assert.match(value, /delivery/);
    assert.match(value, /MISSING/);
  }
  assert.equal(JSON.parse(C.report(r)).findings.find(f => f.code === "MISSING").line, 5);
  assert.ok(C.csv(r).includes("\r\n"));
});

test("the release HTML is reproducible, has two pinned scripts and no external dependencies", () => {
  const build = require("./build.cjs"), { createHash } = require("node:crypto");
  const page = build();
  assert.equal(page, build());
  assert.match(page, /connect-src 'none'/);
  assert.doesNotMatch(page, /<script src=|<link rel="stylesheet"|\bfetch\(|XMLHttpRequest|sendBeacon/);
  const hashes = Array.from(page.matchAll(/<script>([\s\S]*?)<\/script>/g), m =>
    "'sha256-" + createHash("sha256").update(m[1]).digest("base64") + "'");
  assert.equal(hashes.length, 2);
  assert.ok(page.includes("script-src " + hashes.join(" ")));
  assert.equal(require("./package.json").version, C.VERSION);
  assert.ok(page.includes("CueForge v" + C.VERSION));
});

test("size limits are enforced while reading, without trimming the last cue", () => {
  assert.throws(() => C.parse("字".repeat(Math.ceil(C.MAX_BYTES / 3))), /too-large/);
  const input = Array.from({ length: C.MAX_CUES }, (_, i) => cue(i + 1, i * 2000, i * 2000 + 1000, "a")).join("");
  const a = C.parse(input);
  assert.equal(a.cues.length, C.MAX_CUES);
  assert.equal(C.analyze(a, a).stats.paired, C.MAX_CUES);
  assert.equal(C.serialize(a), input);
  assert.throws(() => C.parse(input + one), /too-many/);
});

test("published example has three pairs, one error and five warnings", () => {
  const r = check(cue(1, 1000, 3200) + cue(2, 4000, 6000) + cue(3, 7000, 9500),
    cue(1, 1420, 3000) + cue(2, 4700, 6700) + cue(3, 8000, 8400, "Keep the wheel steady.") +
      cue(4, 8300, 10000, "A note from the studio."));
  assert.deepEqual([r.stats.paired, r.stats.errors, r.stats.warnings], [3, 1, 5]);
  assert.equal(r.stats.medianOffset, 700);
  assert.equal(r.stats.p90AbsOffset, 940);
});

test("pairing agrees with exhaustive search over small tracks, including ties and omissions", () => {
  let seed = 724;
  const random = n => (seed = (seed * 16807) % 2147483647) % n;
  const make = () => {
    let t = 0;
    return C.parse(Array.from({ length: random(5) + 1 }, (_, i) => {
      t += random(10) * 100;
      return cue(i, t, t + random(10) * 100 + 200);
    }).join(""));
  };
  function price(a, b) {
    const distance = Math.abs(a.start + a.end - b.start - b.end) / 2;
    if (distance > 600) return Infinity;
    return distance / (a.start < b.end && b.start < a.end ? 4 : 1);
  }
  for (let pass = 0; pass < 120; pass++) {
    const a = make(), b = make();
    let best = -1, cost = Infinity;
    function visit(i, j, n, score) {
      if (n > best || (n === best && score < cost)) { best = n; cost = score; }
      for (let x = i; x < a.cues.length; x++) for (let y = j; y < b.cues.length; y++) {
        const extra = price(a.cues[x], b.cues[y]);
        if (Number.isFinite(extra)) visit(x + 1, y + 1, n + 1, score + extra);
      }
    }
    visit(0, 0, 0, 0);
    const { rows, stats } = C.analyze(a, b, { pairTolerance: 600 });
    assert.deepEqual(rows.flatMap(r => r.reference || []), a.cues);
    assert.deepEqual(rows.flatMap(r => r.candidate || []), b.cues);
    assert.equal(stats.paired, best);
    assert.equal(rows.reduce((p, r) => p + (r.reference && r.candidate ? price(r.reference, r.candidate) : 0), 0), cost);
  }
});
