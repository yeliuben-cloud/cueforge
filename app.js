/* global CueForge */
(() => {
  "use strict";
  const $ = id => document.getElementById(id), C = CueForge;
  const tracks = { ref: null, cand: null }, loadId = { ref: 0, cand: 0 };
  const limits = ["maxDrift", "maxCps", "minGap"];
  const names = { reference: "参考轨", delivery: "交付轨" };
  const labels = {
    EMPTY: "没有可解析的字幕", TIME: "时间戳格式错误", TIMING: "缺少有效时间行",
    HEADER: "检查 WebVTT 文件头和分隔空行", SEPARATOR: "字幕块之间缺少空行",
    ENCODING: "文件中含有空字符，请检查编码", DURATION: "结束时间必须晚于开始时间",
    BLANK: "字幕正文为空", ORDER: "开始时间没有按顺序排列", MISSING: "没有匹配的交付字幕",
    EXTRA: "没有匹配的参考字幕", NO_OVERLAP: "配对字幕的显示时间不重叠",
    DRIFT: "开始时间偏移过大", SHORT: "显示时间过短", LONG: "显示时间过长",
    CPS: "阅读速度超限", GAP: "字幕间隔过短", OVERLAP: "交付字幕重叠"
  };
  const failures = {
    "too-large": "文件超过 8 MiB，请拆分后检查。",
    "too-many": "字幕条数、问题数或单个字幕块超过处理上限。",
    "encoding": "无法以 UTF-8 读取，请转换编码后重试。",
    "negative-time": "平移会让字幕早于零点，请先手动检查时间轴。",
    "inline-time": "WebVTT 正文内还有时间戳，暂不支持整体平移。",
    "invalid-track": "请先修复字幕格式再平移。",
    "threshold": "请检查数值范围。"
  };
  const demoRef = "1\n00:00:01,000 --> 00:00:03,200\nWelcome to the workshop.\n\n" +
    "2\n00:00:04,000 --> 00:00:06,000\nWe will shape the clay slowly.\n\n" +
    "3\n00:00:07,000 --> 00:00:09,500\nKeep the wheel steady.\n";
  const demoCand = "1\n00:00:01,420 --> 00:00:03,000\nWelcome to the workshop.\n\n" +
    "2\n00:00:04,700 --> 00:00:06,700\nWe will shape the clay slowly.\n\n" +
    "3\n00:00:08,000 --> 00:00:08,400\nKeep the wheel steady.\n\n" +
    "4\n00:00:08,300 --> 00:00:10,000\nA note from the studio.\n";
  const text = (id, value) => { $(id).textContent = value; };
  function element(tag, cls, value) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value !== undefined) el.textContent = value;
    return el;
  }
  const ms = n => n == null ? "—" : (n > 0 ? "+" : "") + Math.round(n) + " ms";
  const clock = t => C.formatTime(t, true).replace(/^00:/, "");
  let result = null, shifted = null;
  function resetReport() {
    result = shifted = null;
    $("issueFilter").replaceChildren();
    text("issueCount", "");
    $("report").hidden = $("shiftPreview").hidden = $("notice").hidden = true;
    $("shiftBtn").setAttribute("aria-expanded", "false");
    $("emptyState").hidden = false;
    const ready = !!(tracks.ref && tracks.cand);
    $("runBtn").disabled = !ready;
    text("prompt", ready ? "点击“开始检查”生成新报告" : "选择两份字幕开始");
    for (const id of ["timeline", "findings", "stats", "reportTitle", "guard", "shiftText", "shiftDetail"])
      $(id).replaceChildren();
    // Do not keep a previous file alive via the pagination closures.
    for (const id of ["moreRows", "moreFindings"]) $(id).onclick = null;
  }
  function setTrack(which, name, source) {
    const t = C.parse(source, name);
    tracks[which] = t;
    text(which + "Name", name);
    text(which + "Hint", t.format.toUpperCase() + " · " + t.cues.length + " 条字幕" +
      (t.errors.length ? " · " + t.errors.length + " 个格式问题" : " · 点击更换"));
    $(which + "Drop").classList.add("ready");
    $(which + "Drop").classList.toggle("invalid", t.errors.length > 0);
    resetReport();
  }
  async function readFile(which, file) {
    if (!file) return;
    const id = ++loadId[which];
    tracks[which] = null;
    resetReport();
    const card = $(which + "Drop");
    card.classList.remove("ready", "invalid");
    text(which + "Name", file.name);
    text(which + "Hint", "读取中…");
    try {
      if (file.size > C.MAX_BYTES) throw Error("too-large");
      const data = await file.arrayBuffer();
      if (loadId[which] !== id) return;
      let input;
      try { input = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data); }
      catch { throw Error("encoding"); }
      setTrack(which, file.name, input);
    } catch (e) {
      if (loadId[which] !== id) return;
      card.classList.add("invalid");
      text(which + "Hint", failures[e.message] || "读取失败，请重新选择。");
    }
  }
  for (const which of ["ref", "cand"]) {
    const input = $(which + "File"), card = $(which + "Drop");
    input.onchange = () => {
      readFile(which, input.files[0]);
      input.value = "";
    };
    card.ondragover = event => { event.preventDefault(); card.classList.add("drag"); };
    card.ondragleave = () => card.classList.remove("drag");
    card.ondrop = event => {
      event.preventDefault();
      card.classList.remove("drag");
      readFile(which, event.dataTransfer.files[0]);
    };
  }
  for (const key of limits) $(key).oninput = resetReport;

  // Limit DOM work to the visible batch. Reports and shifted files always use all cues.
  function batch(id, button, data, render, label) {
    const box = $(id), more = $(button);
    let index = 0;
    box.replaceChildren();
    function append() {
      const group = document.createDocumentFragment();
      const end = Math.min(index + 100, data.length);
      while (index < end) group.append(render(data[index++]));
      box.append(group);
      more.hidden = index === data.length;
      more.textContent = label + " · 余 " + (data.length - index) + " 条";
    }
    more.onclick = append;
    append();
    box.scrollTop = 0;
  }
  function rowView({ reference: r, candidate: c, issue }) {
    const delta = r && c ? c.start - r.start : null;
    const flag = issue || Math.abs(delta) > result.settings.maxDrift;
    const row = element("div", "pair" + (flag ? " flag" : ""));
    const time = element("div", "pair-time");
    const bars = element("div", "bars");
    const left = Math.min((r || c).start, (c || r).start);
    const span = Math.max((r || c).end, (c || r).end) - left;
    for (const [cue, cls, label] of [[r, "ref", "参考"], [c, "cand", "交付"]]) {
      time.append(element("span", cls, label + " " + (cue ? clock(cue.start) : "—")));
      if (cue) {
        const bar = element("i", "bar " + cls);
        bar.style.left = ((cue.start - left) / span * 100) + "%";
        bar.style.width = ((cue.end - cue.start) / span * 100) + "%";
        bar.title = label + " · 第 " + cue.line + " 行 · " + clock(cue.start) + " – " + clock(cue.end);
        bars.append(bar);
      }
    }
    const value = !r ? "额外" : !c ? "缺失" : ms(delta);
    row.append(time, bars, element("span", "delta", value));
    return row;
  }
  function findingView(f) {
    const block = element("div", "finding " + f.severity);
    const location = [names[f.track] + "第 " + f.line + " 行"];
    if (f.relatedLine != null) {
      const related = ["OVERLAP", "GAP"].includes(f.code) ? "交付轨" : "参考轨";
      location.push(related + "第 " + f.relatedLine + " 行");
    }
    if (f.value != null) location.push(f.code === "CPS" ? Number(f.value.toFixed(2)) + " 字/秒" :
      f.code === "DRIFT" ? ms(f.value) : f.value + " ms");
    const info = element("div");
    info.append(element("b", "", labels[f.code] || f.message), element("small", "", location.join(" · ")));
    block.append(element("code", "", f.code), info);
    return block;
  }
  function showFindings() {
    if (!result) return;
    const pick = $("issueFilter").value;
    const all = result.findings;
    const visible = pick === "all" ? all : all.filter(f => pick === f.severity || pick === f.code);
    text("issueCount", "匹配 " + visible.length + " / " + all.length);
    batch("findings", "moreFindings", visible, findingView, "更多问题");
    if (!visible.length) $("findings").append(element("p", "hint",
      all.length ? "没有符合筛选条件的问题。" : "当前阈值下未发现时间或格式问题。"));
  }
  function setupFilters() {
    const select = $("issueFilter");
    const counts = new Map();
    for (const f of result.findings) counts.set(f.code, (counts.get(f.code) || 0) + 1);
    const option = (id, name, total) => select.add(new Option(name + " (" + total + ")", id));
    option("all", "全部问题", result.findings.length);
    option("error", "仅错误", result.stats.errors);
    option("warn", "仅警告", result.stats.warnings);
    for (const [code, count] of counts) option(code, labels[code] || code, count);
    select.disabled = !result.findings.length;
    select.value = "all";
    showFindings();
  }
  $("issueFilter").onchange = showFindings;
  function prepareShift() {
    const s = result.stats;
    const offset = -Math.round(s.medianOffset);
    let reason = "";
    if (tracks.ref.errors.length || tracks.cand.errors.length) reason = "请先修复字幕格式再平移。";
    else if (!s.paired) reason = "没有配对字幕，无法估算整体偏移。";
    else if (!offset) reason = "起点偏移中位数约为零，无需整体平移。";
    else {
      try { shifted = C.serialize(tracks.cand, offset); }
      catch (e) { reason = failures[e.message] || "未能安全生成副本。"; }
    }
    $("shiftBtn").disabled = !!reason;
    $("guard").hidden = !reason;
    text("guard", reason);
    if (reason) return;
    const cue = tracks.cand.cues[0];
    text("shiftText", "交付轨整体平移 " + ms(offset) + " · 共 " + s.candidate + " 条");
    text("shiftDetail", "首条起点 " + clock(cue.start) + " → " + clock(cue.start + offset) +
      "。根据 " + s.paired + " 组配对估算，仍需核对缺段、重叠及变速。");
  }
  function run() {
    if (!tracks.ref || !tracks.cand || !$("controls").reportValidity()) return;
    resetReport();
    try {
      result = C.analyze(tracks.ref, tracks.cand, Object.fromEntries(limits.map(k => [k, $(k).valueAsNumber])));
    } catch (e) {
      text("notice", failures[e.message] || "暂时无法完成检查。");
      $("notice").hidden = false;
      return;
    }
    const s = result.stats;
    $("emptyState").hidden = true;
    $("report").hidden = false;
    text("reportTitle", tracks.cand.name);
    for (const [n, label, cls] of [[s.reference, "参考字幕"], [s.candidate, "交付字幕"], [s.paired, "已配对"],
      [s.errors, "错误", s.errors && "bad"], [s.warnings, "警告", s.warnings && "warn"]]) {
      const item = element("div", "stat " + (cls || ""));
      item.append(element("span", "", label), element("b", "", n));
      $("stats").append(item);
    }
    const p90 = s.p90AbsOffset == null ? "—" : Math.round(s.p90AbsOffset) + " ms";
    text("pairHint", "起点中位偏移 " + ms(s.medianOffset) + " · 绝对偏移 P90 " + p90);
    text("findingCount", s.errors + " 错误 · " + s.warnings + " 警告");
    batch("timeline", "moreRows", result.rows, rowView, "更多配对");
    setupFilters();
    if (!result.rows.length) $("timeline").append(element("p", "hint", "没有可展示的字幕，请检查文件格式。"));
    prepareShift();
    $("reportTitle").focus({ preventScroll: true });
    $("report").scrollIntoView({ block: "nearest" });
  }
  function download(name, content, type) {
    const link = element("a");
    const url = URL.createObjectURL(new Blob([content], { type }));
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  $("controls").onsubmit = event => { event.preventDefault(); run(); };
  $("jsonBtn").onclick = () => result && download("cueforge-report.json", C.report(result), "application/json");
  $("csvBtn").onclick = () => result && download("cueforge-findings.csv", C.csv(result), "text/csv;charset=utf-8");
  $("shiftBtn").onclick = () => {
    $("shiftPreview").hidden = !$("shiftPreview").hidden;
    $("shiftBtn").setAttribute("aria-expanded", String(!$("shiftPreview").hidden));
  };
  $("downloadShift").onclick = () => {
    if (shifted && result && !$("shiftPreview").hidden)
      download("cueforge-shifted." + tracks.cand.format, shifted, "text/plain;charset=utf-8");
  };
  $("sampleBtn").onclick = () => {
    loadId.ref++;
    loadId.cand++;
    setTrack("ref", "workshop-reference.srt", demoRef);
    setTrack("cand", "workshop-delivery.srt", demoCand);
    run();
  };
})();
