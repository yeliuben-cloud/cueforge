"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const C = require("./core.js");
const example = name => path.join(__dirname, "examples", name);
const ref = example("reference.srt"), cand = example("delivery.vtt");
const call = (args, input = "") => spawnSync(process.execPath, [path.join(__dirname, "cli.cjs"), ...args],
  { input, encoding: "utf8", timeout: 12000, windowsHide: true });
const baseline = fs.readFileSync(ref, "utf8");
const delivery = fs.readFileSync(cand, "utf8");
const late = C.serialize(C.parse(baseline), 600);

test("the mixed SRT/VTT exercise matches the browser, including related lines", () => {
  const expected = C.analyze(C.parse(baseline), C.parse(delivery));
  const out = call([ref, cand, "--format", "json"]);
  assert.equal(out.status, 1, out.stderr);
  assert.equal(out.stderr, "");
  const report = JSON.parse(out.stdout);
  assert.deepEqual(report.stats, expected.stats);
  assert.deepEqual(report.findings, JSON.parse(C.report(expected)).findings);
  assert.equal(report.findings.length, 6);
  assert.equal(report.stats.medianOffset, 700);
  const overlap = report.findings.find(f => f.code === "OVERLAP");
  assert.deepEqual([overlap.line, overlap.relatedTrack, overlap.relatedLine, overlap.value], [15, "delivery", 11, 100]);
  assert.equal(call(["--format", "csv", ref, cand]).stdout, C.csv(expected));
});

test("reports omit paths, identifiers, cue content and original text, even for malformed blocks", () => {
  for (const format of ["json", "summary", "csv"]) {
    const x = call([ref, "--format", format, "-"], delivery + "\n\nPRIVATE BROKEN ROW");
    assert.equal(x.status, 1);
    assert.match(x.stdout, /TIMING/);
    assert.doesNotMatch(x.stdout + x.stderr, /PRIVATE|reference\.srt|欢迎|workshop|arrival|shaping|00:03\.000/);
  }
  assert.equal(fs.readFileSync(ref, "utf8"), baseline);
  assert.equal(fs.readFileSync(cand, "utf8"), delivery);
});

test("strict mode escalates warnings, with threshold equality allowed", () => {
  const out = call([ref, "-"], late);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /3 paired · 0 errors · 3 warnings/);
  assert.match(out.stdout, /DRIFT 600 ms/);
  assert.equal(call(["--strict", ref, "-"], late).status, 1);
  assert.equal(call(["--max-drift", "600", ref, "-", "--strict"], late).status, 0);
  assert.equal(call(["--strict", "--min-gap", "0", "--max-cps", "1", ref, ref]).status, 1);
});

test("stdin works on either side and preserves UTF-8 BOM, CRLF and non-ASCII text", () => {
  const src = "\uFEFF" + baseline.replace(/\r?\n/g, "\r\n").replace("Welcome to the workshop.", "你好");
  for (const args of [[ref, "-"], ["-", ref]]) {
    const x = call(["--format", "json", "--strict", ...args], src);
    assert.equal(x.status, 0, x.stderr);
    assert.deepEqual(JSON.parse(x.stdout).findings, []);
  }
  assert.equal(call(["--", ref, ref]).status, 0);
  assert.equal(call(["--strict", "-", ref], "").status, 1);
});

test("bad flags, paths and encodings fail without a partial report or a path in stderr", () => {
  for (const args of [[], [ref], ["-", "-"], [ref, cand, ref], ["--bad"], ["--format", "html", ref, ref],
    ["--min-gap", "2001", ref, ref], ["--max-drift", "1.1", ref, ref], ["--max-cps", "0", ref, ref],
    ["--strict", "--strict", ref, ref], [ref, example("PRIVATE-MISSING.vtt")], [__dirname, ref]]) {
    const x = call(args);
    assert.equal(x.status, 2);
    assert.equal(x.stdout, "");
    assert.match(x.stderr, /^CueForge:/);
    assert.doesNotMatch(x.stderr, /PRIVATE-MISSING|reference\.srt/);
  }
  assert.match(call(["--help"]).stdout, /--max-drift/);
  for (const b of [Buffer.from([0xff]), Buffer.alloc(C.MAX_BYTES + 1, 65)]) {
    const x = call([ref, "-"], b);
    assert.equal(x.status, 2);
    assert.equal(x.stdout, "");
    assert.match(x.stderr, /Delivery (?:must be UTF-8|exceeds 8 MiB)/);
  }
});
