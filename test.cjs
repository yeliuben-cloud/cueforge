"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("./core.js");

const srt = `1\n00:00:01,000 --> 00:00:03,000\nHello <i>world</i>\n\n2\n00:00:04,000 --> 00:00:05,000\nNext line\n`;

test("parses SRT with BOM, CRLF and keeps cue line evidence", () => {
  const track = C.parse("\uFEFF" + srt.replaceAll("\n", "\r\n"), "a.srt");
  assert.equal(track.format, "srt");
  assert.equal(track.cues.length, 2);
  assert.equal(track.cues[0].start, 1000);
  assert.equal(track.cues[0].line, 1);
  assert.equal(track.errors.length, 0);
});

test("parses VTT identifiers and cue settings, then round-trips them", () => {
  const track = C.parse("WEBVTT - demo\n\nalpha\n00:00:01.250 --> 00:00:02.500 align:start\nHi\n", "a.vtt");
  assert.equal(track.format, "vtt");
  assert.equal(track.cues[0].id, "alpha");
  assert.equal(track.cues[0].settings, "align:start");
  assert.match(C.serialize(track), /alpha\n00:00:01\.250 --> 00:00:02\.500 align:start/);
});

test("reports missing, extra, overlap, drift and reading-speed evidence", () => {
  const ref = C.parse(srt, "reference.srt");
  const candidate = C.parse(`1\n00:00:01,700 --> 00:00:02,000\nThis line is much too fast to read\n\n3\n00:00:08,000 --> 00:00:09,000\nExtra\n\n4\n00:00:08,500 --> 00:00:10,000\nOverlap\n`, "candidate.srt");
  const result = C.analyze(ref, candidate, { maxDrift: 500, minDuration: 700, maxCps: 20 });
  assert.ok(result.stats.paired >= 1);
  assert.ok(result.findings.some(f => f.code === "MISSING"));
  assert.ok(result.findings.some(f => f.code === "EXTRA"));
  assert.ok(result.findings.some(f => f.code === "OVERLAP"));
  assert.ok(result.findings.some(f => f.code === "CPS"));
  assert.match(C.report(result), /"tool": "CueForge"/);
});

test("serializing with a shift never mutates the parsed track", () => {
  const track = C.parse(srt, "sample.srt"), before = track.cues[0].start;
  const output = C.serialize(track, 250);
  assert.match(output, /00:00:01,250 --> 00:00:03,250/);
  assert.equal(track.cues[0].start, before);
});

test("malformed and empty input produces line-numbered parser errors", () => {
  const bad = C.parse("1\n00:xx --> 00:00:01,000\nNope\n\n", "bad.srt");
  assert.ok(bad.errors.some(e => e.code === "time"));
  assert.ok(C.parse("not a subtitle", "empty.srt").errors.some(e => e.code === "empty"));
});
