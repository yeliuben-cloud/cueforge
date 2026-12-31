#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const C = require("./core.js");

const help = `CueForge · check two subtitle tracks without copying their text into the report
  node cli.cjs [options] REFERENCE DELIVERY
  node cli.cjs examples/reference.srt examples/delivery.vtt --format json
  node cli.cjs --strict --max-drift 250 reference.vtt -

  --format summary|json|csv   default summary
  --strict                    flag warnings as well as errors
  --max-drift N               maximum start offset in ms (0–5000, default 500)
  --max-cps N                 characters per second (1–100, default 20)
  --min-gap N                 minimum delivery gap in ms (0–2000, default 80)
  --                          treat remaining arguments as paths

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
  let literal = false, format = "summary", strict = false;
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (literal || token === "-" || !token.startsWith("-")) { paths.push(token); continue; }
    if (token === "--") { literal = true; continue; }
    if (token === "--help" || token === "-h") return { help: true };
    if (seen.has(token)) throw Error("Repeated option. See --help.");
    seen.add(token);
    if (token === "--strict") strict = true;
    else if (token === "--format") {
      format = args[++i];
      if (!["summary", "json", "csv"].includes(format)) throw Error("Invalid format.");
    } else if (limits.has(token)) {
      const [key, min, max] = limits.get(token), value = args[++i];
      if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
        throw Error(token + " expects an integer from " + min + " to " + max + ".");
      config[key] = Number(value);
    } else throw Error("Unknown option. See --help.");
  }
  if (paths.length !== 2 || paths.some(p => !p) || paths.every(p => p === "-"))
    throw Error("Supply two tracks. Only one may be stdin. See --help.");
  return { paths, format, strict, config };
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

async function run(args) {
  const opts = parseArgs(args);
  if (opts.help) return process.stdout.write(help);
  const ref = await read(opts.paths[0], "Reference");
  const delivery = await read(opts.paths[1], "Delivery");
  const result = C.analyze(ref, delivery, opts.config);
  const format = { json: C.report, csv: C.csv, summary }[opts.format];
  process.stdout.write(format(result));
  if (result.stats.errors || (opts.strict && result.stats.warnings)) process.exitCode = 1;
}

run(process.argv.slice(2)).catch(error => {
  console.error("CueForge: " + error.message);
  process.exitCode = 2;
});
