"use strict";

// CueForge is intentionally dependency-free. The same core runs in Node tests
// and in the browser, so every finding is deterministic and reproducible.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CueForge = factory();
})(this, function () {
  const MAX_CUES = 10000;
  const MAX_BYTES = 8 * 1024 * 1024;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  function parseTime(value) {
    const m = String(value).trim().replace(",", ".").match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/);
    if (!m) throw Error("bad-time");
    const h = Number(m[1] || 0), min = Number(m[2]), sec = Number(m[3]);
    if (min > 59 || sec > 59) throw Error("bad-time");
    return h * 3600000 + min * 60000 + sec * 1000 + Number((m[4] || "").padEnd(3, "0"));
  }
  function formatTime(ms, vtt = false) {
    const n = Math.max(0, Math.round(ms));
    const h = Math.floor(n / 3600000), min = Math.floor(n / 60000) % 60;
    const sec = Math.floor(n / 1000) % 60, milli = n % 1000;
    return String(h).padStart(2, "0") + ":" + String(min).padStart(2, "0") + ":" +
      String(sec).padStart(2, "0") + (vtt ? "." : ",") + String(milli).padStart(3, "0");
  }
  function stripTags(text) {
    return String(text).replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "");
  }
  function parse(input, name = "subtitle") {
    if (typeof input !== "string" || new TextEncoder().encode(input).length > MAX_BYTES) throw Error("too-large");
    const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const lines = text.split("\n"), vtt = /^WEBVTT(?:\s|$)/i.test(text);
    const cues = [], errors = [];
    let i = vtt ? 1 : 0;
    while (i < lines.length) {
      while (i < lines.length && !lines[i].trim()) i++;
      if (i >= lines.length) break;
      if (vtt && /^(NOTE|STYLE|REGION)(?:\s|$)/i.test(lines[i])) {
        i++; while (i < lines.length && lines[i].trim()) i++; continue;
      }
      const startLine = i + 1;
      let id = "";
      if (!lines[i].includes("-->")) { id = lines[i].trim(); i++; }
      if (i >= lines.length || !lines[i].includes("-->")) { errors.push({ line: startLine, code: "timing" }); while (i < lines.length && lines[i].trim()) i++; continue; }
      const timing = lines[i].split("-->");
      const startToken = timing[0].trim(), endToken = timing[1].trim().split(/\s+/)[0];
      try {
        const start = parseTime(startToken), end = parseTime(endToken);
        i++; const body = [];
        while (i < lines.length && lines[i].trim()) body.push(lines[i++]);
        const textValue = body.join("\n");
        cues.push({ id: id || String(cues.length + 1), start, end, text: textValue, line: startLine, settings: timing[1].trim().slice(endToken.length).trim() });
      } catch { errors.push({ line: startLine, code: "time" }); i++; while (i < lines.length && lines[i].trim()) i++; }
    }
    if (!cues.length) errors.push({ line: 1, code: "empty" });
    if (cues.length > MAX_CUES) throw Error("too-many");
    return { name, format: vtt ? "vtt" : "srt", cues, errors, bom: /^\uFEFF/.test(input) };
  }
  function serialize(track, shift = 0) {
    const vtt = track.format === "vtt";
    const body = track.cues.map((c, index) => {
      const a = formatTime(c.start + shift, vtt), b = formatTime(c.end + shift, vtt);
      const id = vtt ? (c.id && !/^\d+$/.test(c.id) ? c.id + "\n" : "") : String(index + 1) + "\n";
      const settings = vtt && c.settings ? " " + c.settings : "";
      return id + a + " --> " + b + settings + "\n" + c.text;
    }).join("\n\n");
    return (vtt ? "WEBVTT\n\n" : "") + body + "\n";
  }
  function percentile(values, p) {
    if (!values.length) return null;
    const a = values.slice().sort((x, y) => x - y), at = (a.length - 1) * p;
    const lo = Math.floor(at), hi = Math.ceil(at);
    return a[lo] + (a[hi] - a[lo]) * (at - lo);
  }
  function pair(reference, candidate, tolerance = 1500) {
    const used = new Set(), result = [];
    for (const cue of reference.cues) {
      let best = null, score = Infinity;
      for (let j = 0; j < candidate.cues.length; j++) {
        if (used.has(j)) continue;
        const other = candidate.cues[j];
        const overlap = Math.max(0, Math.min(cue.end, other.end) - Math.max(cue.start, other.start));
        const distance = Math.abs((cue.start + cue.end) / 2 - (other.start + other.end) / 2);
        const candidateScore = overlap ? distance * 0.25 : distance;
        if (candidateScore < score) { score = candidateScore; best = { index: j, cue: other, overlap, distance }; }
      }
      if (!best || best.distance > tolerance) result.push({ reference: cue, candidate: null, issue: "missing" });
      else { used.add(best.index); result.push({ reference: cue, candidate: best.cue, issue: best.overlap ? null : "drift", distance: best.distance, overlap: best.overlap }); }
    }
    const extras = candidate.cues.filter((_, i) => !used.has(i)).map(cue => ({ reference: null, candidate: cue, issue: "extra" }));
    return result.concat(extras);
  }
  function analyze(reference, candidate, options = {}) {
    const cfg = { maxCps: 20, minGap: 80, maxDrift: 500, minDuration: 700, maxDuration: 8000, ...options };
    const rows = pair(reference, candidate, cfg.pairTolerance || 1500), findings = [];
    const offsets = [], points = [];
    for (const row of rows) {
      const c = row.candidate, r = row.reference;
      if (!c) { findings.push({ severity: "error", code: "MISSING", cue: r, message: "Candidate cue is missing" }); continue; }
      if (!r) { findings.push({ severity: "warn", code: "EXTRA", cue: c, message: "Candidate cue has no reference" }); continue; }
      const offset = c.start - r.start; offsets.push(offset);
      points.push([(r.start + r.end) / 2, (c.start + c.end) / 2]);
      if (row.issue === "drift") findings.push({ severity: "warn", code: "NO_OVERLAP", cue: c, reference: r, message: "Paired cues do not overlap" });
      if (Math.abs(offset) > cfg.maxDrift) findings.push({ severity: "warn", code: "DRIFT", cue: c, reference: r, value: offset, message: "Timing offset exceeds limit" });
      const duration = c.end - c.start, cps = stripTags(c.text).replace(/\s/g, "").length / Math.max(duration / 1000, 0.001);
      if (duration < cfg.minDuration) findings.push({ severity: "warn", code: "SHORT", cue: c, value: duration, message: "Cue is too brief" });
      if (duration > cfg.maxDuration) findings.push({ severity: "warn", code: "LONG", cue: c, value: duration, message: "Cue stays on screen too long" });
      if (cps > cfg.maxCps) findings.push({ severity: "warn", code: "CPS", cue: c, value: cps, message: "Reading speed exceeds limit" });
    }
    for (let i = 1; i < candidate.cues.length; i++) if (candidate.cues[i].start < candidate.cues[i - 1].end)
      findings.push({ severity: "error", code: "OVERLAP", cue: candidate.cues[i], reference: candidate.cues[i - 1], message: "Candidate cues overlap" });
    const median = percentile(offsets, 0.5), p90 = percentile(offsets.map(Math.abs), 0.9);
    let slope = 0;
    if (points.length > 1) {
      const mx = points.reduce((s, p) => s + p[0], 0) / points.length, my = points.reduce((s, p) => s + p[1], 0) / points.length;
      const den = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
      if (den) slope = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / den - 1;
    }
    return { rows, findings, stats: { reference: reference.cues.length, candidate: candidate.cues.length, paired: offsets.length, medianOffset: median, p90AbsOffset: p90, driftRate: slope, errors: findings.filter(f => f.severity === "error").length, warnings: findings.filter(f => f.severity === "warn").length } };
  }
  function report(result) {
    return JSON.stringify({ tool: "CueForge", version: 1, generatedAt: new Date().toISOString(), stats: result.stats,
      findings: result.findings.map(f => ({ severity: f.severity, code: f.code, line: f.cue?.line || null, value: f.value ?? null, message: f.message })) }, null, 2) + "\n";
  }
  return { MAX_CUES, parse, serialize, analyze, report, formatTime, stripTags };
});
