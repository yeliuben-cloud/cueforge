"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const C = require("./core.js");
const en = "examples/dual-en.srt", zh = "examples/dual-zh.vtt";
const read = p => fs.readFileSync(path.join(__dirname, p), "utf8");
const a = read(en), b = read(zh);
const review = (left = a, right = b, settings) => C.analyze(C.parse(left), C.parse(right), settings);
const dual = (...args) => C.bilingual(review(...args));
const cli = (...args) => spawnSync(process.execPath, ["cli.cjs", "--format", "bilingual", ...args, en, zh],
  { cwd: __dirname, encoding: "utf8" });

test("matched SRT and VTT keep reference boundaries and sequence numbers in either order", () => {
  const r = review();
  const first = C.bilingual(r), flipped = C.bilingual(r, true);
  assert.deepEqual(first, { blocked: null, count: 3, deliveryFirst: false, fast: 0, firstFast: null });
  assert.deepEqual(C.parse(C.bilingualCopy(first)).cues.map(c => [c.id, c.start, c.end]),
    [["1", 1000, 3200], ["2", 4000, 6000], ["3", 7000, 9500]]);
  assert.match(C.bilingualCopy(first), /Welcome to the workshop\.\n欢迎来到陶艺工坊。/);
  assert.match(C.bilingualCopy(flipped), /欢迎来到陶艺工坊。\nWelcome to the workshop\./);
  assert.doesNotMatch(JSON.stringify(first) + C.csv(r) + C.report(r), /workshop|转盘|intro/);
  assert.throws(() => C.bilingualCopy({ ...first }));
  assert.throws(() => C.bilingual(r, "first"));
});

test("one line per language with CRLF, BOM, tabs and Unicode, no positioning or notes", () => {
  const left = "\ufeff" + a.replace("Welcome to", "  Hello 👋 \n\tto").replace(/\r?\n/g, "\r\n");
  const p = dual(left, b.replace("intro", "NOTE Private\n\nintro").replace("00:03.200", "00:03.200 line:10%"));
  const out = C.bilingualCopy(p);
  assert.match(out, /Hello 👋 to the workshop\./);
  assert.doesNotMatch(out, /NOTE|Private|line:|\r|\ufeff/);
  assert.equal(C.parse(out).cues.every(c => c.text.split("\n").length === 2), true);
});

test("reject invalid inputs, missing or extra cues, reference and delivery overlaps", () => {
  assert.equal(dual("", b).blocked, "invalid-track");
  assert.equal(dual(a, b.split("wheel")[0]).blocked, "unpaired");
  assert.equal(dual(a.split("3\n00:00:07")[0].split("3\r\n00:00:07")[0], b).blocked, "unpaired");
  assert.equal(dual(a.replace("03,200", "04,100")).blocked, "overlap");
  assert.equal(dual(a, b.replace("03.200", "04.100")).blocked, "overlap");
  assert.equal(dual(a, b, { maxDrift: 99 }).blocked, "alignment");
  assert.equal(dual(a, b, { maxDrift: 100 }).blocked, null);
  assert.equal(dual(a.replace("03,200", "01,100"), b).blocked, "alignment");
});

test("never emit a partial file for ambiguous markup, timing or escape sequences", () => {
  for (const s of ["<b>R</b>", "<00:01.500>", "{\\i1}", "&amp;", "\\N", "\u2028", "-->"]) {
    const plan = dual(a.replace("clay", s), b);
    assert.deepEqual(plan, { blocked: "plain-text", pair: 2 });
    assert.throws(() => C.bilingualCopy(plan));
  }
});

test("recheck the combined reading speed against the actual output duration", () => {
  const p = dual(a, b, { maxCps: 14 });
  assert.equal(p.fast, 1);
  assert.equal(p.firstFast, 2);
  const strict = cli("--strict", "--max-cps", "14");
  assert.equal(strict.status, 1);
  assert.equal(strict.stdout, "");
  assert.doesNotMatch(strict.stderr, /欢迎|workshop/);
});

test("CLI matches the browser core, warns only on stderr and rejects mixed preview modes", () => {
  const normal = cli("--delivery-first", "--max-cps", "14");
  assert.equal(normal.status, 0);
  assert.equal(normal.stdout, C.bilingualCopy(C.bilingual(review(), true)));
  assert.match(normal.stderr, /Combined CPS/);
  for (const [args, code] of [[["--max-drift", "20"], 1], [["--preview-shift"], 2],
    [["--shift-ms", "20"], 2], [["--rate", "24", "25"], 2]]) {
    const stopped = cli(...args);
    assert.equal(stopped.status, code);
    assert.equal(stopped.stdout, "");
  }
});
