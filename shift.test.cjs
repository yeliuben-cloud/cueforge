"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const C = require("./core.js");
const example = n => path.join(__dirname, "examples", n);
const ref = example("reference.srt"), cand = example("delivery.vtt");
const read = file => fs.readFileSync(file, "utf8");
const sample = () => C.analyze(C.parse(read(ref)), C.parse(read(cand)));
const one = (t, text = "private-test-cue") =>
  "1\n" + C.formatTime(t) + " --> " + C.formatTime(t + 1200) + "\n" + text + "\n";
const check = (a, b, config) => C.analyze(C.parse(a, "secret-A.srt"), C.parse(b, "secret-B.srt"), config);
const cli = (args, input = "") => spawnSync(process.execPath, [path.join(__dirname, "cli.cjs"), ...args],
  { input, encoding: "utf8", timeout: 15000, windowsHide: true });

test("median preview checks a real copy and detects re-pairing despite identical pair counts", () => {
  const original = sample(), snapshot = JSON.stringify(original);
  const p = C.previewShift(original);
  assert.equal(p.shiftMs, -700);
  assert.equal(p.mode, "median"); assert.equal(p.blocked, null);
  assert.deepEqual([p.before.paired, p.after.paired, p.pairsLost, p.pairsGained], [3, 3, 1, 1]);
  assert.deepEqual(p.pairChanges, [{ referenceLine: 9, beforeLine: 11, afterLine: 15 }]);
  assert.deepEqual(p.alerts, ["PAIR_LOSS"]);
  assert.deepEqual([p.before.medianOffset, p.after.medianOffset], [700, 0]);
  assert.deepEqual([p.before.p90AbsOffset, p.after.p90AbsOffset], [940, 536]);
  assert.deepEqual([p.before.warnings, p.after.warnings], [5, 4]);
  assert.deepEqual([p.before.OVERLAP, p.after.OVERLAP], [1, 1]);
  const copy = C.shiftedCopy(p);
  assert.match(copy, /00:00\.720 --> 00:02\.300/);
  const verified = C.analyze(C.parse(read(ref)), C.parse(copy));
  assert.equal(verified.stats.medianOffset, p.after.medianOffset);
  assert.equal(verified.stats.warnings, p.after.warnings);
  assert.equal(JSON.stringify(original), snapshot);
});
test("preview reports and CSV contain metrics but never file names, identifiers or captions", () => {
  const p = C.previewShift(check(one(1000), one(1222)));
  const report = JSON.stringify(p) + C.previewCsv(p);
  assert.doesNotMatch(report, /private-test|secret-A|secret-B|-->|\.srt/);
  assert.match(C.previewCsv(p), /median,-222,,medianOffset,222,0,0,0,/);
  assert.match(C.shiftedCopy(p), /private-test-cue/);
  assert.throws(() => C.shiftedCopy(JSON.parse(JSON.stringify(p))), /no-copy/);
  assert.throws(() => C.previewShift({}), /invalid-review/);
});
test("only timestamp spans change, preserving BOM, CRLF, metadata, identifiers, settings and Unicode", () => {
  const vtt = "\uFEFFWEBVTT\r\n\r\nNOTE secret\r\na\r\n\r\nsecret-identifier\r\n00:01.500 --> 00:02.700 align:start\r\n歌词之外";
  const p = C.previewShift(check(one(1000), vtt));
  assert.equal(C.shiftedCopy(p), vtt.replace("01.500", "01.000").replace("02.700", "02.200"));
  assert.doesNotMatch(JSON.stringify(p), /secret|歌词|align/);
});
test("no pair and zero estimates block automatic shifts but permit a known manual offset", () => {
  const far = check(one(1000), one(12000));
  assert.equal(C.previewShift(far).blocked, "no-pairs");
  const p = C.previewShift(far, -11000);
  assert.equal(p.suggestedMs, null);
  assert.equal(p.mode, "manual");
  assert.deepEqual(p.pairChanges, [{ referenceLine: 1, beforeLine: null, afterLine: 1 }]);
  assert.equal(p.after.errors, 0);
  const identical = check(one(2000), one(2000));
  assert.equal(C.previewShift(identical).blocked, "zero-shift");
  assert.equal(C.previewShift(identical, 1).after.medianOffset, 1);
});
test("format, inline timing, negative-time and unsafe values block exports", () => {
  const valid = one(1000);
  const inline = "WEBVTT\n\n00:01.100 --> 00:03.000\nA<00:02.100>B";
  for (const [report, offset, code] of [
    [check("bad", valid), 250, "invalid-track"], [check(valid, "bad"), 250, "invalid-track"],
    [check(valid, inline), 1, "inline-time"], [check(valid, valid), -1001, "negative-time"],
    [check(valid, valid), Number.MAX_SAFE_INTEGER, "bad-shift"], [check(valid, valid), 0, "zero-shift"]
  ]) {
    const p = C.previewShift(report, offset);
    assert.equal(p.blocked, code);
    assert.equal(p.after, null);
    assert.throws(() => C.shiftedCopy(p), /no-copy/);
  }
  for (const x of [NaN, Infinity, "2", 1.5]) assert.throws(() => C.previewShift(check(valid, valid), x), /bad-shift/);
});
test("manual changes use the original delivery on every run and keep the same thresholds", () => {
  const report = check(one(1000), one(1100), { maxDrift: 120, maxCps: 95 });
  const a = C.previewShift(report, 50), b = C.previewShift(report, -100);
  assert.equal(a.before.DRIFT, 0); assert.equal(a.after.DRIFT, 1);
  assert.deepEqual(a.alerts, ["MORE_WARNINGS", "HIGHER_P90"]);
  assert.equal(b.after.medianOffset, 0); assert.equal(b.after.warnings, 0);
  assert.equal(C.shiftedCopy(b), one(1000));
  assert.equal(C.shiftedCopy(a), one(1150));
  assert.equal(C.previewShift(report, -1100).after.medianOffset, -1000);
});
test("losing every pair signals a regression even without a remaining median", () => {
  const p = C.previewShift(check(one(1000), one(1100)), 8000);
  assert.equal(p.after.paired, 0); assert.equal(p.after.medianOffset, null);
  assert.deepEqual(p.pairChanges, [{ referenceLine: 1, beforeLine: 1, afterLine: null }]);
  assert.ok(p.alerts.includes("NO_PAIRS"));
  assert.ok(p.alerts.includes("MORE_ERRORS"));
});
test("CLI and core preview match for summary, CSV and JSON without altering either file", () => {
  const a = read(ref), b = read(cand), p = C.previewShift(sample());
  const base = [ref, cand, "--preview-shift"];
  const r = cli([...base, "--format", "json"]);
  assert.equal(r.status, 1); assert.deepEqual(JSON.parse(r.stdout), p);
  assert.equal(cli([...base, "--format", "csv"]).stdout, C.previewCsv(p));
  assert.match(cli(base).stdout, /REFERENCE 9 · DELIVERY 11 -> 15/);
  assert.equal(read(ref), a); assert.equal(read(cand), b);
});
test("CLI manual preview supports stdin, flags worsening shifts in strict mode and blocks negative time", () => {
  const args = [ref, "-", "--shift-ms", "+600", "--format", "json"];
  const ok = cli(args, read(ref));
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).after.DRIFT, 3);
  assert.equal(cli([...args, "--strict"], read(ref)).status, 1);
  const bad = cli([ref, ref, "--shift-ms", "-1001"]);
  assert.equal(bad.status, 1); assert.match(bad.stdout, /Blocked: negative-time/);
  assert.equal(cli([ref, ref, "--preview-shift"]).status, 1);
});
test("bad manual offsets and duplicate flags never print partial reports", () => {
  for (const args of [["--shift-ms"], ["--shift-ms", "-3.4"], ["--shift-ms", "1e3"], ["--shift-ms", "9007199254740992"],
    ["--shift-ms", "1", "--shift-ms", "2"], ["--preview-shift", "--preview-shift"]]) {
    const r = cli([ref, cand, ...args]);
    assert.equal(r.status, 2); assert.equal(r.stdout, ""); assert.doesNotMatch(r.stderr, /reference|delivery\.vtt/);
  }
});
