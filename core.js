"use strict";

// Shared by index.html, the downloadable offline build and the Node test suite.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CueForge = factory();
})(this, function () {
  const MAX_CUES = 10000, MAX_BYTES = 8 * 1024 * 1024;
  const VERSION = "0.6.0";
  const encoder = new TextEncoder();
  // Source offsets are private. Reports and serialized analysis results need no raw source.
  const sources = new WeakMap();
  const reviews = new WeakMap(), copies = new WeakMap();
  const defaults = Object.freeze({ maxCps: 20, minGap: 80, maxDrift: 500,
    minDuration: 700, maxDuration: 8000, pairTolerance: 1500 });

  function parseTime(value, vtt) {
    const m = value.match(/^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)([.,])(\d{3})$/);
    if (!m || (vtt && m[4] !== ".")) throw Error("time");
    const ms = Number(m[1] || 0) * 3600000 + Number(m[2]) * 60000 + Number(m[3]) * 1000 + Number(m[5]);
    if (!Number.isSafeInteger(ms)) throw Error("time");
    return ms;
  }

  function formatTime(ms, vtt = false) {
    const n = Math.round(ms);
    if (!Number.isSafeInteger(n) || n < 0) throw Error("bad-time");
    const two = v => String(v).padStart(2, "0");
    return two(Math.floor(n / 3600000)) + ":" + two(Math.floor(n / 60000) % 60) + ":" +
      two(Math.floor(n / 1000) % 60) + (vtt ? "." : ",") + String(n % 1000).padStart(3, "0");
  }

  function stripTags(text) {
    return String(text).replace(/<[^<>\n]*>/g, "").replace(/\{\\[^{}]*\}/g, "");
  }
  function characters(text) {
    let count = 0;
    for (const c of stripTags(text).replace(/\s/g, "")) count++;
    return count;
  }

  function parse(input, name = "subtitle") {
    if (typeof input !== "string" || input.length > MAX_BYTES || encoder.encode(input).length > MAX_BYTES)
      throw Error("too-large");
    const bom = input.startsWith("\uFEFF");
    const vtt = /^\uFEFF?WEBVTT(?:[ \t\r\n]|$)/.test(input);
    const cues = [], errors = [], stamps = [];
    let block = [], inline = false, line = 0, order = -1, invalidEncoding = false;
    function problem(at, code) {
      if (errors.length >= MAX_CUES) throw Error("too-many");
      errors.push({ line: at, code });
    }
    if (!vtt && /\.vtt$/i.test(name)) problem(1, "header");

    function flush(parts) {
      const first = parts[0], leading = first.text;
      if (vtt && first.line === 1) {
        // Header metadata is preserved, but a cue without a separator must never disappear.
        const timing = parts.find(p => p.text.includes("-->"));
        if (timing) problem(timing.line, "header");
        return;
      }
      if (vtt && /^(?:NOTE(?:[ \t]|$)|(?:STYLE|REGION)[ \t]*$)/.test(leading)) {
        const timing = parts.find(p => p.text.includes("-->"));
        if (timing) problem(timing.line, "separator");
        return;
      }
      const i = leading.includes("-->") ? 0 : 1;
      const timing = parts[i];
      if (!timing || !timing.text.includes("-->") || (i && !vtt && !/^\d+$/.test(leading.trim()))) {
        problem(first.line, "timing");
        return;
      }
      const match = timing.text.match(/^([ \t]*)(\S+)([ \t]+-->[ \t]+)(\S+)([ \t].*)?$/);
      if (!match || match[5]?.includes("-->")) return problem(timing.line, "time");
      let start, end;
      try {
        start = parseTime(match[2], vtt);
        end = parseTime(match[4], vtt);
      } catch { return problem(timing.line, "time"); }
      if (end <= start) return problem(timing.line, "duration");
      if (start < order) problem(timing.line, "order");
      order = start;
      const body = parts.slice(i + 1);
      const fused = body.find(p => p.text.includes("-->") && (vtt || /^\s*\d+:[^\n]*-->/.test(p.text)));
      if (fused) problem(fused.line, "separator");
      const text = body.map(p => p.text).join("\n");
      const length = characters(text);
      if (!length) problem(timing.line, "blank");
      if (vtt && /<\d+:\d[^<>\n]*>/.test(text)) inline = true;
      if (cues.length >= MAX_CUES) throw Error("too-many");
      const offset = timing.offset + match[1].length;
      stamps.push({ offset, token: match[2], ms: start },
        { offset: offset + match[2].length + match[3].length, token: match[4], ms: end });
      cues.push({ id: i ? leading.trim() : String(cues.length + 1), start, end, text, length,
        line: first.line, timingLine: timing.line, settings: (match[5] || "").trim() });
    }

    // Scan original text so that CR, CRLF, mixed endings and a missing final newline survive.
    for (const m of input.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
      line++;
      const skip = line === 1 && bom ? 1 : 0;
      const text = m[1].slice(skip);
      if (!invalidEncoding && text.includes("\0")) {
        problem(line, "encoding");
        invalidEncoding = true;
      }
      if (text.trim()) {
        if (block.length >= 100000) throw Error("too-many");
        block.push({ offset: m.index + skip, text, line });
      } else if (block.length) {
        flush(block);
        block = [];
      }
    }
    if (block.length) flush(block);
    if (!cues.length) problem(1, "empty");
    const track = { name, format: vtt ? "vtt" : "srt", cues, errors, bom };
    sources.set(track, { input, stamps, inline, valid: errors.length === 0 });
    return track;
  }

  // A fixed frame count plays for oldRate / newRate times the duration.
  // Use fractions all the way to the single millisecond rounding step.
  const frameRates = Object.freeze(["24000/1001", "24", "25", "30000/1001", "30", "48", "50", "60000/1001", "60"]);
  function rateChange(from, to) {
    const left = String(from), right = String(to);
    if (!frameRates.includes(left) || !frameRates.includes(right) || left === right) throw Error("bad-rate");
    const [a, b = 1] = left.split("/").map(Number), [c, d = 1] = right.split("/").map(Number);
    const n = a * d, m = b * c;
    let x = n, y = m;
    while (y) [x, y] = [y, x % y];
    return { from: left, to: right, numerator: n / x, denominator: m / x };
  }
  // Pairs are one-based cue positions in file order, never SRT identifiers.
  function anchorMap(result, first, last) {
    const tracks = reviews.get(result);
    if (!tracks) throw Error("invalid-review");
    function point(pair) {
      if (typeof pair !== "string" || !/^[1-9]\d{0,5}:[1-9]\d{0,5}$/.test(pair)) throw Error("bad-anchor");
      const [delivery,reference] = pair.split(":").map(Number);
      const a = tracks.candidate.cues[delivery - 1], b = tracks.reference.cues[reference - 1];
      if (!a || !b) throw Error("bad-anchor");
      return { delivery, reference, fromMs:a.start, toMs:b.start };
    }
    const a = point(first), b = point(last);
    if (a.delivery >= b.delivery || a.reference >= b.reference ||
        a.fromMs >= b.fromMs || a.toMs >= b.toMs) throw Error("anchor-order");
    if (a.fromMs === a.toMs && b.fromMs === b.toMs) throw Error("same-anchors");
    return { first:a, last:b, numerator:b.toMs-a.toMs, denominator:b.fromMs-a.fromMs };
  }
  function previewAnchors(result, first, last) {
    return previewTime(result, null, null, anchorMap(result,first,last));
  }
  function convert(ms, shift, rate) {
    if (!rate) return ms + shift;
    const d = BigInt(rate.denominator);
    if (rate.first) {
      const {toMs,fromMs} = rate.first;
      const exact = BigInt(toMs)*d + (BigInt(ms)-BigInt(fromMs))*BigInt(rate.numerator);
      if (exact < 0n) throw Error("negative-time");
      return Number((exact + d/2n) / d);
    }
    const scaled = (BigInt(ms) * BigInt(rate.numerator) + d / 2n) / d;
    return Number(scaled + BigInt(shift));
  }

  // Replace only timestamp spans. Never rebuild the track from parsed cue text.
  function serialize(track, shift = 0) {
    return rewrite(track, shift, null);
  }
  function rewrite(track, shift, rate) {
    const source = sources.get(track);
    if (!source?.valid) throw Error("invalid-track");
    if (!Number.isSafeInteger(shift)) throw Error("bad-shift");
    if (!shift && !rate) return source.input;
    if (source.inline) throw Error("inline-time");
    const chunks = [];
    let pos = 0, start = null;
    for (const { offset, token, ms } of source.stamps) {
      const moved = convert(ms, shift, rate);
      if (moved < 0) throw Error("negative-time");
      if (!Number.isSafeInteger(moved)) throw Error("bad-shift");
      if (start === null) start = moved;
      else {
        if (moved <= start) throw Error("collapsed-cue");
        start = null;
      }
      let out = formatTime(moved, token.includes("."));
      const firstColon = token.indexOf(":");
      if (firstColon === token.lastIndexOf(":")) {
        if (moved < 3600000) out = out.slice(3);
      } else out = out.padStart(firstColon + 10, "0");
      chunks.push(source.input.slice(pos, offset), out);
      pos = offset + token.length;
    }
    chunks.push(source.input.slice(pos));
    const result = chunks.join("");
    if (encoder.encode(result).length > MAX_BYTES) throw Error("too-large");
    return result;
  }

  function percentile(values, p) {
    if (!values.length) return null;
    const a = values.slice().sort((x, y) => x - y), at = (a.length - 1) * p;
    const lo = Math.floor(at), hi = Math.ceil(at);
    return a[lo] + (a[hi] - a[lo]) * (at - lo);
  }
  const center = c => c.start + (c.end - c.start) / 2;
  const overlap = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
  function paired(reference, candidate) {
    const shared = overlap(reference, candidate);
    return { reference, candidate, overlap: shared, issue: shared ? null : "drift",
      distance: Math.abs(center(reference) - center(candidate)) };
  }

  // Maximize the number of monotone pairs, then minimize weighted midpoint distance.
  // Keep one score row and two bits per cell for the traceback (25 MB at 10k x 10k).
  function pair(a, b, tolerance) {
    const n = a.length, m = b.length;
    if (n === m && a.every((c, i) => Math.abs(center(c) - center(b[i])) <= tolerance))
      return a.map((c, i) => paired(c, b[i])); // Only one full ordered matching exists.
    const count = new Uint16Array(m + 1), cost = new Float64Array(m + 1);
    const steps = new Uint8Array(Math.ceil(n * m / 4));
    const mids = b.map(center);
    for (let i = 1; i <= n; i++) {
      let diagN = 0, diagCost = 0;
      const ref = a[i - 1], middle = center(ref);
      for (let j = 1; j <= m; j++) {
        const aboveN = count[j], aboveCost = cost[j];
        let k = aboveN, best = aboveCost, step = 0;
        if (count[j - 1] > k || (count[j - 1] === k && cost[j - 1] < best)) {
          k = count[j - 1];
          best = cost[j - 1];
          step = 1;
        }
        const d = Math.abs(middle - mids[j - 1]);
        if (d <= tolerance) {
          const price = diagCost + (overlap(ref, b[j - 1]) ? d / 4 : d);
          if (diagN + 1 > k || (diagN + 1 === k && price < best)) {
            k = diagN + 1;
            best = price;
            step = 2;
          }
        }
        diagN = aboveN;
        diagCost = aboveCost;
        count[j] = k;
        cost[j] = best;
        const index = (i - 1) * m + j - 1;
        steps[index >> 2] |= step << (2 * (index & 3));
      }
    }
    const rows = [];
    let i = n, j = m;
    while (i || j) {
      const idx = (i - 1) * m + j - 1;
      const step = !i ? 1 : !j ? 0 : (steps[idx >> 2] >> (2 * (idx & 3))) & 3;
      if (step === 2) rows.push(paired(a[--i], b[--j]));
      else if (step === 1) rows.push({ reference: null, candidate: b[--j], issue: "extra" });
      else rows.push({ reference: a[--i], candidate: null, issue: "missing" });
    }
    return rows.reverse();
  }

  const messages = {
    EMPTY: "No cues found", TIME: "Malformed timestamp", TIMING: "Expected a cue timing line",
    SEPARATOR: "Check the blank line before this cue", HEADER: "Invalid or missing WebVTT header separator",
    ENCODING: "Unexpected NUL character", DURATION: "End must be after start",
    BLANK: "No visible text", ORDER: "Start times are out of order",
    MISSING: "No delivery cue paired", EXTRA: "No reference cue paired",
    NO_OVERLAP: "Paired cues do not overlap", DRIFT: "Start offset exceeds the limit",
    SHORT: "Cue is too brief", LONG: "Cue stays on screen too long",
    CPS: "Reading speed exceeds the limit", GAP: "Gap below minimum", OVERLAP: "Delivery cues overlap"
  };
  function analyze(reference, candidate, options = {}) {
    const cfg = {};
    for (const key of Object.keys(defaults)) {
      const v = options[key] === undefined ? defaults[key] : options[key];
      if (!Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) throw Error("threshold");
      cfg[key] = v;
    }
    if (!cfg.maxCps || cfg.maxDuration < cfg.minDuration) throw Error("threshold");
    const findings = [], offsets = [], points = [];
    function add(code, track, cue, value = null, related = null, severity = "warn") {
      findings.push({ severity, code, track, line: cue.line, cue, value, reference: related,
        relatedLine: related?.line ?? null, message: messages[code] });
    }
    for (const [track, file] of [["reference", reference], ["delivery", candidate]]) {
      for (const error of file.errors) add(error.code.toUpperCase(), track, error, null, null, "error");
    }
    const rows = pair(reference.cues, candidate.cues, cfg.pairTolerance);
    for (const { reference: r, candidate: c, issue } of rows) {
      if (!c) { add("MISSING", "reference", r, null, null, "error"); continue; }
      if (!r) add("EXTRA", "delivery", c);
      else {
        const delta = c.start - r.start;
        offsets.push(delta);
        points.push([center(r), center(c)]);
        if (issue === "drift") add("NO_OVERLAP", "delivery", c, null, r);
        if (Math.abs(delta) > cfg.maxDrift) add("DRIFT", "delivery", c, delta, r);
      }
      const duration = c.end - c.start, cps = c.length * 1000 / duration;
      if (duration < cfg.minDuration) add("SHORT", "delivery", c, duration);
      if (duration > cfg.maxDuration) add("LONG", "delivery", c, duration);
      if (cps > cfg.maxCps) add("CPS", "delivery", c, cps);
    }

    // A nested short cue must not hide its still-visible predecessor.
    let running = null;
    for (const c of candidate.cues.slice().sort((a, b) => a.start - b.start)) {
      if (running) {
        const gap = c.start - running.end;
        if (gap < 0) add("OVERLAP", "delivery", c, overlap(running, c), running, "error");
        else if (gap < cfg.minGap) add("GAP", "delivery", c, gap, running);
      }
      if (!running || c.end > running.end) running = c;
    }
    let driftRate = 0;
    if (points.length > 1) {
      const mx = points.reduce((s, p) => s + p[0], 0) / points.length;
      const my = points.reduce((s, p) => s + p[1], 0) / points.length;
      const den = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
      if (den) driftRate = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / den - 1;
    }
    const errors = findings.filter(f => f.severity === "error").length;
    const result = { rows, findings, settings: cfg, stats: { reference: reference.cues.length,
      candidate: candidate.cues.length, paired: offsets.length, medianOffset: percentile(offsets, 0.5),
      p90AbsOffset: percentile(offsets.map(Math.abs), 0.9), driftRate,
      errors, warnings: findings.length - errors } };
    reviews.set(result, { reference, candidate });
    return result;
  }

  // Keep raw text out of the serializable preview, including blocked previews.
  function measurements(result) {
    const { paired, medianOffset, p90AbsOffset, errors, warnings } = result.stats;
    const values = { paired, medianOffset, p90AbsOffset, errors, warnings,
      DRIFT: 0, NO_OVERLAP: 0, MISSING: 0, EXTRA: 0, OVERLAP: 0, GAP: 0, CPS: 0, SHORT: 0, LONG: 0 };
    for (const item of result.findings) {
      if (Object.hasOwn(values, item.code)) values[item.code]++;
    }
    return values;
  }

  function shiftOptions(result) {
    const tracks = reviews.get(result);
    if (!tracks) throw Error("invalid-review");
    const { reference, candidate } = tracks;
    let reason = null;
    if (reference.errors.length || candidate.errors.length) reason = "invalid-track";
    else if (sources.get(candidate)?.inline) reason = "inline-time";
    const offset = result.stats.paired ? -Math.round(result.stats.medianOffset) || 0 : null;
    return { reason, offset };
  }

  function pairChanges(original, checked) {
    const byReference = new Map();
    for (const row of checked.rows) {
      if (row.reference) byReference.set(row.reference.line, row.candidate?.line ?? null);
    }
    const changes = [];
    for (const row of original.rows) {
      if (!row.reference) continue;
      const line = row.reference.line, before = row.candidate?.line ?? null;
      const after = byReference.get(line) ?? null;
      if (before !== after) changes.push({ referenceLine: line, beforeLine: before, afterLine: after });
    }
    return changes;
  }

  function previewShift(result, requested = null, rates = null) {
    return previewTime(result, requested, rates === null ? null : rateChange(rates.from, rates.to), null);
  }

  function previewTime(result, requested, playback, anchors) {
    const rate = anchors || playback;
    const { offset, reason } = shiftOptions(result);
    const { reference, candidate } = reviews.get(result);
    const shift = requested ?? (rate ? 0 : offset);
    if (shift !== null && !Number.isSafeInteger(shift)) throw Error("bad-shift");
    const preview = {
      tool: "CueForge", toolVersion: VERSION, format: "cueforge-shift/1",
      mode: requested === null ? "median" : "manual", shiftMs: shift, suggestedMs: offset,
      settings: { ...result.settings }, before: measurements(result), after: null,
      blocked: null, pairsLost: null, pairsGained: null, pairChanges: [], alerts: []
    };
    if (anchors) {
      preview.format = "cueforge-anchors/1";
      preview.mode = "anchors";
      preview.anchors = anchors;
      preview.shiftMs = preview.suggestedMs = preview.range = null;
      preview.outside = candidate.cues.filter(c => c.start < anchors.first.fromMs || c.end > anchors.last.fromMs).length;
    } else if (rate) {
      preview.format = "cueforge-rate/1";
      preview.mode = "rate";
      preview.rate = rate;
      preview.suggestedMs = null;
      preview.range = null;
    }
    preview.blocked = reason || (shift === null ? "no-pairs" : !rate && shift === 0 ? "zero-shift" : null);
    if (preview.blocked) return preview;
    let text, moved;
    try {
      text = rewrite(candidate, shift, rate);
      moved = parse(text, "shifted." + candidate.format);
    } catch (e) {
      if (!["collapsed-cue", "negative-time", "inline-time", "bad-shift", "invalid-track", "too-large", "too-many"].includes(e.message)) throw e;
      preview.blocked = e.message;
      return preview;
    }
    if (moved.errors.length || moved.cues.length !== candidate.cues.length ||
        moved.cues.some((c, i) => c.start !== convert(candidate.cues[i].start, shift, rate) ||
          c.end !== convert(candidate.cues[i].end, shift, rate) || c.text !== candidate.cues[i].text)) {
      preview.blocked = "round-trip";
      return preview;
    }
    if (rate) {
      const endTime = track => track.cues.reduce((end, cue) => Math.max(end, cue.end), 0);
      preview.range = { firstBefore: candidate.cues[0].start, firstAfter: moved.cues[0].start,
        endBefore: endTime(candidate), endAfter: endTime(moved) };
    }
    const checked = analyze(reference, moved, result.settings);
    preview.pairChanges = pairChanges(result, checked);
    preview.pairsLost = preview.pairChanges.filter(c => c.beforeLine !== null).length;
    preview.pairsGained = preview.pairChanges.filter(c => c.afterLine !== null).length;
    preview.after = measurements(checked);
    if (preview.pairsLost) preview.alerts.push("PAIR_LOSS");
    if (!preview.after.paired) preview.alerts.push("NO_PAIRS");
    if (preview.after.errors > preview.before.errors) preview.alerts.push("MORE_ERRORS");
    if (preview.after.warnings > preview.before.warnings) preview.alerts.push("MORE_WARNINGS");
    if (preview.before.p90AbsOffset !== null && preview.after.p90AbsOffset > preview.before.p90AbsOffset)
      preview.alerts.push("HIGHER_P90");
    copies.set(preview, text);
    return preview;
  }

  function shiftedCopy(preview) {
    if (!copies.has(preview)) throw Error("no-copy");
    return copies.get(preview);
  }

  function previewCsv(preview) {
    const keys = Object.keys(preview.before);
    const a = preview.anchors;
    const extra = a ? ",delivery1,reference1,sourceMs1,targetMs1,delivery2,reference2,sourceMs2,targetMs2,outside" :
      preview.rate ? ",sourceRate,targetRate,numerator,denominator" : "";
    const rate = preview.rate;
    const fields = a ? [a.first.delivery,a.first.reference,a.first.fromMs,a.first.toMs,
      a.last.delivery,a.last.reference,a.last.fromMs,a.last.toMs,preview.outside] : rate ? ["fps " + rate.from, "fps " + rate.to, rate.numerator, rate.denominator] : [];
    const rows = ["mode,shiftMs,blocked,metric,before,after,pairsLost,pairsGained,alerts" + extra];
    for (const k of keys) rows.push([preview.mode, preview.shiftMs, preview.blocked, k, preview.before[k],
      preview.after?.[k], preview.pairsLost, preview.pairsGained, preview.alerts.join("|"), ...fields].join(","));
    return rows.join("\r\n") + "\r\n";
  }

  // Keep the text-bearing SRT separate from both the review and the export status.
  const dualTracks = new WeakMap();
  function bilingual(result, deliveryFirst = false) {
    const source = reviews.get(result);
    if (!source || typeof deliveryFirst !== "boolean") throw Error("invalid-track");
    const stop = (blocked, pair = null) => ({ blocked, pair });
    const { reference, candidate } = source;
    if (reference.errors.length || candidate.errors.length) return stop("invalid-track");
    if (result.rows.length !== reference.cues.length || result.rows.length !== candidate.cues.length)
      return stop("unpaired");
    const parts = [];
    let fast = 0, firstFast = null;
    for (const [i, row] of result.rows.entries()) {
      const a = reference.cues[i], b = candidate.cues[i], n = i + 1;
      if (row.reference !== a || row.candidate !== b) return stop("unpaired", n);
      if (i && (a.start < reference.cues[i - 1].end || b.start < candidate.cues[i - 1].end))
        return stop("overlap", n);
      if (!overlap(a, b) || Math.abs(a.start - b.start) > result.settings.maxDrift)
        return stop("alignment", n);
      // Do not silently remove formatting, speaker tags, time codes or direction marks.
      const lines = [];
      for (const cue of deliveryFirst ? [b, a] : [a, b]) {
        if (/[<>\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029]|\{\\|\\[Nnh]|&(?:#\d+|#x[\da-f]+|[a-z]+);/i.test(cue.text))
          return stop("plain-text", n);
        lines.push(cue.text.split("\n").map(s => s.trim()).join(" "));
      }
      if ((a.length + b.length) * 1000 / (a.end - a.start) > result.settings.maxCps) {
        fast++;
        firstFast ??= n;
      }
      parts.push(n + "\n" + formatTime(a.start) + " --> " + formatTime(a.end) + "\n" + lines.join("\n"));
    }
    const srt = parts.join("\n\n") + "\n";
    if (encoder.encode(srt).length > MAX_BYTES) return stop("too-large");
    const checked = parse(srt);
    if (checked.errors.length || checked.cues.length !== parts.length) return stop("round-trip");
    const plan = { blocked: null, count: parts.length, deliveryFirst, fast, firstFast };
    dualTracks.set(plan, srt);
    return plan;
  }
  function bilingualCopy(plan) {
    if (!dualTracks.has(plan)) throw Error("unavailable");
    return dualTracks.get(plan);
  }

  function evidence({ severity, code, track, line, relatedLine, value, message }) {
    const relatedTrack = relatedLine === null ? null : ["GAP", "OVERLAP"].includes(code) ? "delivery" : "reference";
    return { severity, code, track, line, relatedTrack, relatedLine, value,
      unit: value === null ? null : code === "CPS" ? "cps" : "ms", message };
  }
  function report(result) {
    return JSON.stringify({ tool: "CueForge", version: 1, toolVersion: VERSION, generatedAt: new Date().toISOString(),
      settings: result.settings, stats: result.stats, findings: result.findings.map(evidence) }, null, 2) + "\n";
  }
  function csv(result) {
    const columns = ["severity", "code", "track", "line", "relatedTrack", "relatedLine", "value", "unit", "message"];
    const quote = x => '"' + String(x ?? "").replaceAll('"', '""') + '"';
    return [columns.join(","), ...result.findings.map(f => {
      const item = evidence(f);
      return columns.map(key => quote(item[key])).join(",");
    })].join("\r\n") + "\r\n";
  }
  return { previewAnchors, bilingual, bilingualCopy, frameRates, rateChange, shiftOptions, previewShift, shiftedCopy, previewCsv,
    MAX_CUES, MAX_BYTES, VERSION, parse, serialize, analyze, report, csv, formatTime, stripTags };
});
