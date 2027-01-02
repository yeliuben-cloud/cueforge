#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const C = require("./core.js");

const help = `CueForge · check two subtitle tracks without copying their text into the report
  node cli.cjs [options] REFERENCE DELIVERY
  node cli.cjs examples/reference.srt examples/delivery.vtt --format json
  node cli.cjs --strict --max-drift 250 reference.vtt -

  --format summary|json|csv   default summary
  --format bilingual          print checked two-line SRT including subtitle text
  --delivery-first            put delivery above reference in bilingual SRT
  --preview-shift             recheck a temporary copy using the negative median
  --shift-ms N                preview a manual shift instead, signed integer ms
  --rate FROM TO              same frames at a different playback speed
                              e.g. --rate 24 25 or --rate 24000/1001 24
                              optional --shift-ms is applied after scaling
  --anchors D:R D:R           match two delivery:reference cue starts, positions from 1
                              e.g. --anchors 1:1 3:3 (separate from shift or rate)
  --format aligned            print aligned delivery with text, requires --anchors
  --strict                    flag warnings as well as errors
  --max-drift N               maximum start offset in ms (0–5000, default 500)
  --max-cps N                 characters per second (1–100, default 20)
  --min-gap N                 minimum delivery gap in ms (0–2000, default 80)
  --                          treat remaining arguments as paths

Preview mode checks the original and the copy. Blocked shifts exit 1.
One input may be - for UTF-8 stdin. Exit 0 on success, 1 for flagged findings,
2 for argument, input or resource errors. Input files are never modified.
`;
const limits = new Map([
  ["--max-drift", ["maxDrift", 0, 5000]],
  ["--max-cps", ["maxCps", 1, 100]],
  ["--min-gap", ["minGap", 0, 2000]]
]);

function parseArgs(args) {
  const paths = [], seen = new Set(), config = {};
  let rate = null, anchors = null;
  let literal = false, format = "summary", strict = false, preview = false, shift = null;
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (literal || token === "-" || !token.startsWith("-")) { paths.push(token); continue; }
    if (token === "--") { literal = true; continue; }
    if (token === "--help" || token === "-h") return { help: true };
    if (seen.has(token)) throw Error("Repeated option. See --help.");
    seen.add(token);
    if (token === "--strict") strict = true;
    else if (token === "--delivery-first") continue;
    else if (token === "--preview-shift") preview = true;
    else if (token === "--anchors") {
      anchors = [args[++i], args[++i]];
      if (!anchors.every(x => /^[1-9]\d{0,5}:[1-9]\d{0,5}$/.test(x))) throw Error("Use --anchors D:R D:R with one-based positions.");
      preview = true;
    }
    else if (token === "--rate") {
      try { rate = C.rateChange(args[++i], args[++i]); }
      catch { throw Error("Choose two different frame rates from " + C.frameRates.join(", ")); }
      preview = true;
    }
    else if (token === "--shift-ms") {
      const value = args[++i];
      if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
        throw Error("--shift-ms expects a signed integer in milliseconds.");
      preview = true;
      shift = Number(value);
    }
    else if (token === "--format") {
      format = args[++i];
      if (!["summary", "json", "csv", "bilingual", "aligned"].includes(format)) throw Error("Invalid format.");
    } else if (limits.has(token)) {
      const [key, min, max] = limits.get(token), value = args[++i];
      if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
        throw Error(token + " expects an integer from " + min + " to " + max + ".");
      config[key] = Number(value);
    } else throw Error("Unknown option. See --help.");
  }
  if (paths.length !== 2 || paths.some(p => !p) || paths.every(p => p === "-"))
    throw Error("Supply two tracks. Only one may be stdin. See --help.");
  if (rate && seen.has("--preview-shift")) throw Error("Use --rate with an optional --shift-ms only.");
  if (anchors && (rate || shift !== null || seen.has("--preview-shift")))
    throw Error("Use --anchors alone without rate or shift flags.");
  if (format === "aligned" && !anchors) throw Error("--format aligned requires --anchors.");
  const deliveryFirst = seen.has("--delivery-first");
  if (deliveryFirst && format !== "bilingual") throw Error("--delivery-first requires --format bilingual.");
  if (format === "bilingual" && preview) throw Error("Check shifts separately from bilingual export.");
  return { paths, format, strict, config, preview, shift, rate, deliveryFirst, anchors };
}

async function read(file, track) {
  const chunks = [];
  let length = 0;
  try {
    if (file !== "-" && !fs.statSync(file).isFile()) throw Error("input");
    const stream = file === "-" ? process.stdin : fs.createReadStream(file);
    for await (const chunk of stream) {
      length += chunk.length;
      if (length > C.MAX_BYTES) throw Error("too-large");
      chunks.push(chunk);
    }
  } catch (e) {
    throw Error(track + (e.message === "too-large" ? " exceeds 8 MiB." : " could not be read."));
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch { throw Error(track + " must be UTF-8."); }
  // The parser uses the extension for a missing WebVTT header. Keep paths out of errors.
  try { return C.parse(text, track + (/\.vtt$/i.test(file) ? ".vtt" : "")); }
  catch { throw Error(track + " exceeds a parser limit."); }
}

function summary(result) {
  const s = result.stats;
  const total = (n, what) => n + " " + what + (n === 1 ? "" : "s");
  const lines = [s.paired + " paired · " + total(s.errors, "error") + " · " + total(s.warnings, "warning"),
    "Median start offset: " + (s.medianOffset === null ? "n/a" : s.medianOffset + " ms")];
  for (const f of result.findings) {
    const value = f.value === null ? "" : " " + (f.code === "CPS" ? Number(f.value.toFixed(2)) + " cps" : f.value + " ms");
    lines.push(f.severity.toUpperCase() + " " + f.track + ":" + f.line + " " + f.code + value);
  }
  return lines.join("\n") + "\n";
}

function shiftSummary(p) {
  const lines = ["Shift preview (" + p.mode + ") · " + (p.shiftMs === null ? "n/a" : p.shiftMs + " ms")];
  if (p.anchors) {
    const {first:a,last:b}=p.anchors;
    lines[0] = "Two anchors (ms): "+a.fromMs+" -> "+a.toMs+", "+b.fromMs+" -> "+b.toMs+
      " · "+p.outside+" cues extend outside the anchor interval";
  }
  if (p.rate) {
    lines[0] = "Rate preview " + p.rate.from + " -> " + p.rate.to + " fps · " +
      p.rate.numerator + "/" + p.rate.denominator + " of original time · shift " + p.shiftMs + " ms";
    if (p.range) lines.push("Last end: " + p.range.endBefore + " -> " + p.range.endAfter + " ms");
  }
  if (p.blocked) return lines[0] + "\nBlocked: " + p.blocked + "\n";
  const show = v => v === null ? "n/a" : Number(v.toFixed(2));
  for (const key of Object.keys(p.before)) {
    lines.push(key + "\t" + show(p.before[key]) + " -> " + show(p.after[key]));
  }
  lines.push(p.pairsLost + " pairs lost · " + p.pairsGained + " gained");
  for (const change of p.pairChanges) {
    lines.push("REFERENCE " + change.referenceLine + " · DELIVERY " +
      (change.beforeLine ?? "-") + " -> " + (change.afterLine ?? "-"));
  }
  if (p.alerts.length) lines.push("Review: " + p.alerts.join(", "));
  return lines.join("\n") + "\n";
}

async function run(args) {
  const opts = parseArgs(args);
  if (opts.help) return process.stdout.write(help);
  const ref = await read(opts.paths[0], "Reference");
  const delivery = await read(opts.paths[1], "Delivery");
  const result = C.analyze(ref, delivery, opts.config);
  if (opts.format === "bilingual") {
    const plan = C.bilingual(result, opts.deliveryFirst);
    if (plan.blocked || (opts.strict && (result.stats.warnings || plan.fast))) {
      console.error("Bilingual export blocked: " + (plan.blocked || "warnings") +
        (plan.pair ? " at pair " + plan.pair : ""));
      process.exitCode = 1;
      return;
    }
    if (plan.fast) console.error("Combined CPS over limit: " + plan.fast + " (first pair " + plan.firstFast + ")");
    process.stdout.write(C.bilingualCopy(plan));
    return;
  }
  if (opts.preview) {
    const p = opts.anchors ? C.previewAnchors(result,...opts.anchors) : C.previewShift(result, opts.shift, opts.rate);
    if (opts.format === "aligned") {
      if (p.blocked || p.after.errors || (opts.strict && (p.before.errors || p.before.warnings || p.after.warnings || p.alerts.length))) {
        console.error("Alignment export blocked: "+(p.blocked || "review findings"));
        process.exitCode = 1;
      } else process.stdout.write(C.shiftedCopy(p));
      return;
    }
    const content = opts.format === "json" ? JSON.stringify(p, null, 2) + "\n" :
      opts.format === "csv" ? C.previewCsv(p) : shiftSummary(p);
    process.stdout.write(content);
    if (p.blocked || p.before.errors || p.after.errors ||
        (opts.strict && (p.before.warnings || p.after.warnings || p.alerts.length))) process.exitCode = 1;
    return;
  }
  const format = { json: C.report, csv: C.csv, summary }[opts.format];
  process.stdout.write(format(result));
  if (result.stats.errors || (opts.strict && result.stats.warnings)) process.exitCode = 1;
}

run(process.argv.slice(2)).catch(error => {
  console.error("CueForge: " + error.message);
  process.exitCode = 2;
});
