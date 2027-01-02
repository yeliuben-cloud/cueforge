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
    "bad-shift": "请输入整数毫秒数，例如 -350 或 120。时间戳需在可表示范围内。",
    "no-pairs": "没有可用于估算的配对。可输入已知偏移量再预览。",
    "zero-shift": "平移量为零，无需生成副本。可输入其他偏移量再预览。",
    "collapsed-cue": "换算后有字幕时长不足 1 毫秒，已停止导出。",
    "bad-anchor": "请填写存在的交付轨序号:参考轨序号，例如 1:1，按出现顺序从 1 开始。",
    "anchor-order": "第二组的序号和起点都必须晚于第一组。",
    "same-anchors": "两处时间已一致，无需校准。",
    "bad-rate": "请选择两个不同的帧率。",
    "round-trip": "复查无法还原原始字幕结构，已停止导出。",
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
  const dualZh = "WEBVTT\n\nintro\n00:01.100 --> 00:03.200\n欢迎来到陶艺工坊。\n\nclay\n00:04.050 --> 00:06.100\n慢慢给陶泥塑形。\n\nwheel\n00:07.000 --> 00:09.400\n稳住转盘。\n";
  let result = null, preview = null, dual = null;
  function resetReport() {
    result = dual = null;
    $("dualPanel").open = $("dualFirst").checked = false;
    $("dualSave").disabled = $("dualText").hidden = true;
    text("dualText", "");
    text("dualStatus", "");
    clearPreview();
    $("shiftMs").value = "";
    $("useRate").checked = $("useAnchors").checked = false;
    $("useRate").disabled = $("shiftField").hidden = false;
    $("anchorFields").hidden = true;
    $("anchorA").value = "1:1"; $("anchorB").value = "3:3";
    $("rateFrom").value = "24";
    $("rateTo").value = "25";
    $("rateFields").hidden = true;
    $("shiftMs").placeholder = "留空自动估算";
    text("downloadShift", "下载平移副本");
    text("shiftAdvice", "");
    $("issueFilter").replaceChildren();
    text("issueCount", "");
    $("report").hidden = $("shiftPreview").hidden = $("notice").hidden = true;
    $("shiftBtn").setAttribute("aria-expanded", "false");
    text("shiftBtn", "时间轴校准");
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
  const shiftLabels = { paired: "配对数", medianOffset: "中位偏移（ms）", p90AbsOffset: "绝对偏移 P90（ms）",
    errors: "错误", warnings: "警告", DRIFT: "偏移超限", NO_OVERLAP: "配对无交集", MISSING: "缺段",
    EXTRA: "多余", OVERLAP: "交付轨重叠", GAP: "间隔过短", CPS: "阅读速度超限", SHORT: "过短", LONG: "过长" };
  const alerts = { PAIR_LOSS: "原配对有变化", NO_PAIRS: "复查后没有配对", MORE_ERRORS: "错误增加",
    MORE_WARNINGS: "警告增加", HIGHER_P90: "绝对偏移 P90 增大" };
  function clearPreview() {
    preview = null;
    $("downloadShift").disabled = $("previewJson").disabled = true;
    $("shiftMetrics").replaceChildren();
    $("changedPairs").replaceChildren();
    $("shiftStatus").className = "";
    text("shiftText", "");
    text("shiftDetail", "");
  }
  function prepareShift() {
    const { offset, reason } = C.shiftOptions(result);
    $("shiftBtn").disabled = !!reason;
    $("guard").hidden = !reason;
    text("guard", failures[reason] || "");
    const anchored = $("useAnchors").checked;
    $("anchorFields").hidden = !anchored;
    $("shiftField").hidden = $("useRate").disabled = anchored;
    if (anchored) {
      $("useRate").checked = false;
      $("rateFields").hidden = true;
      text("downloadShift","下载校准副本");
      text("shiftAdvice","选取两处内容相同的字幕。每组填 交付轨序号:参考轨序号（按出现顺序从 1 开始）。例如 1:1 和 3:3。校准会延伸到整条轨道。");
      return;
    }
    const converting = $("useRate").checked;
    $("rateFields").hidden = !converting;
    $("shiftMs").placeholder = converting ? "留空为 0" : "留空自动估算";
    text("downloadShift", converting ? "下载变速副本" : "下载平移副本");
    if (converting) {
      text("shiftAdvice", "仅适用于相同画面帧数改变播放速度。先按原帧率 ÷ 新帧率换算，再平移。留空不额外平移。");
      return;
    }
    text("shiftAdvice", (offset === null ? "无法自动估算" : "建议 " + ms(offset)) + " · 负数提前，正数延后");
  }
  function runPreview() {
    clearPreview();
    if (!result) return;
    const anchored = $("useAnchors").checked;
    const input = anchored ? "" : $("shiftMs").value.trim();
    try {
      if (input && !/^[+-]?\d+$/.test(input)) throw Error("bad-shift");
      const rate = $("useRate").checked ? { from: $("rateFrom").value, to: $("rateTo").value } : null;
      preview = anchored ? C.previewAnchors(result, $("anchorA").value.trim(), $("anchorB").value.trim()) :
        C.previewShift(result, input ? Number(input) : null, rate);
      if (preview.blocked) throw Error(preview.blocked);
    } catch (error) {
      $("shiftStatus").className = "attention";
      text("shiftText", failures[error.message] || "无法生成平移副本，请检查原文件。");
      return;
    }
    $("downloadShift").disabled = $("previewJson").disabled = false;
    const p = preview, cue = tracks.cand.cues[0];
    if (p.anchors && p.after.errors) $("downloadShift").disabled = true;
    const status = p.alerts.map(code => alerts[code]).join("、");
    $("shiftStatus").className = status ? "attention" : "";
    text("shiftText", p.anchors ? "两点校准 · "+clock(p.anchors.first.fromMs)+" → "+clock(p.anchors.first.toMs)+
      " · "+clock(p.anchors.last.fromMs)+" → "+clock(p.anchors.last.toMs) : p.rate ? p.rate.from + " → " + p.rate.to + " fps · 额外平移 " + ms(p.shiftMs) +
      " · 首条起点 " + clock(p.range.firstBefore) + " → " + clock(p.range.firstAfter) :
      (p.mode === "manual" ? "手动" : "建议") + "平移 " + ms(p.shiftMs) +
      " · 首条起点 " + clock(cue.start) + " → " + clock(cue.start + p.shiftMs));
    text("shiftDetail", (p.anchors && p.after.errors ? "校准后仍有错误，已暂停导出字幕。" : "") + (status ? status + "，请核对时间线。" : "") +
      "原配对解除 " + p.pairsLost + " 组，新增 " + p.pairsGained + " 组。" +
      (p.anchors ? "有 "+p.outside+" 条字幕部分或全部在两点之外，请复查片头、片尾和阅读速度。" : p.rate ? "末尾时间 " + clock(p.range.endBefore) + " → " + clock(p.range.endAfter) +
        "。变速会影响时长与阅读速度，请核对完整报告。" : "整体平移不会改变字幕时长和同轨重叠。"));
    const show = n => n == null ? "—" : String(Number(n.toFixed(2)));
    for (const [key, label] of Object.entries(shiftLabels)) {
      const a = p.before[key], b = p.after[key];
      if (Object.hasOwn(labels, key) && !a && !b) continue;
      const item = element("div", "shift-stat");
      const values = element("strong", "");
      const score = n => key === "paired" ? -n : Math.abs(n);
      const cls = a == null || b == null || score(a) === score(b) ? "" : score(b) < score(a) ? "better" : "worse";
      values.append(element("span", "", show(a)), element("span", "arrow", "→"), element("span", cls, show(b)));
      item.append(element("span", "", label), values);
      $("shiftMetrics").append(item);
    }
    if (p.pairChanges.length) {
      const box = $("changedPairs");
      box.append(element("b", "", "对应关系变化 · 按原文件行号核对"));
      for (const row of p.pairChanges.slice(0, 8)) {
        const line = n => n === null ? "未配对" : "第 " + n + " 行";
        box.append(element("p", "", "参考轨 " + line(row.referenceLine) + " · 交付轨 " +
          line(row.beforeLine) + " → " + line(row.afterLine)));
      }
      if (p.pairChanges.length > 8) box.append(element("p", "", "仅展示前 8 项，复查 JSON 包含全部变化。"));
    }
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
    const box = $("shiftPreview");
    box.hidden = !box.hidden;
    $("shiftBtn").setAttribute("aria-expanded", String(!box.hidden));
    $("shiftBtn").textContent = box.hidden ? "时间轴校准" : "收起复查";
    if (!box.hidden && !preview) runPreview();
  };
  $("shiftForm").onsubmit = event => { event.preventDefault(); runPreview(); };
  $("shiftMs").oninput = () => { clearPreview(); text("shiftText", "数值已更改，请重新预览后再导出。"); };
  for (const id of ["rateFrom", "rateTo"]) {
    for (const value of C.frameRates) $(id).append(new Option(value, value));
    $(id).onchange = () => $("shiftMs").oninput();
  }
  $("anchorA").oninput = $("anchorB").oninput = $("shiftMs").oninput;
  $("useAnchors").onchange = $("useRate").onchange = () => { prepareShift(); $("shiftMs").oninput(); };
  $("autoShift").onclick = () => {
    $("shiftMs").value = ""; $("useAnchors").checked = $("useRate").checked = false; prepareShift(); runPreview();
  };
  $("previewJson").onclick = () => {
    if (preview?.after && !$("shiftPreview").hidden)
      download(preview.anchors ? "cueforge-anchor-preview.json" : preview.rate ? "cueforge-rate-preview.json" : "cueforge-shift-preview.json", JSON.stringify(preview, null, 2) + "\n", "application/json");
  };
  $("downloadShift").onclick = () => {
    if (preview?.after && !(preview.anchors && preview.after.errors) && result && !$("shiftPreview").hidden)
      download((preview.anchors ? "cueforge-aligned." : preview.rate ? "cueforge-retimed." : "cueforge-shifted.") + tracks.cand.format, C.shiftedCopy(preview), "text/plain;charset=utf-8");
  };
  function renderDual() {
    if (!result || !$("dualPanel").open) return;
    dual = C.bilingual(result, $("dualFirst").checked);
    $("dualSave").disabled = $("dualText").hidden = !!dual.blocked;
    text("dualText", "");
    if (dual.blocked) {
      const why = {
        "invalid-track": "先修复两轨中的字幕格式问题。",
        "unpaired": "需要所有字幕按原顺序一一配对，请检查缺段或多余段落。",
        "overlap": "同一轨内存在重叠字幕，请先调整时间。",
        "alignment": "两轨显示时间无交集，或开始偏移超限。",
        "plain-text": "仅支持纯文本，请检查标签、实体、转义或控制字符。"
      };
      text("dualStatus", (dual.pair ? "第 " + dual.pair + " 对 · " : "") +
        (why[dual.blocked] || failures[dual.blocked]));
      return;
    }
    text("dualStatus", dual.count + " 对 · 合并后 " + dual.fast + " 条阅读速度超限" +
      (dual.fast ? "（首个为第 " + dual.firstFast + " 对）" : "") + " · 预览前 " + Math.min(dual.count, 3) + " 对");
    text("dualText", C.bilingualCopy(dual).split("\n\n", 3).join("\n\n").slice(0, 2400));
  }
  $("dualFirst").onchange = $("dualPanel").ontoggle = renderDual;
  $("dualSave").onclick = () => {
    if (result && dual && !dual.blocked && $("dualPanel").open)
      download("cueforge-bilingual.srt", C.bilingualCopy(dual), "text/plain;charset=utf-8");
  };
  $("anchorDemo").onclick = () => {
    loadId.ref++;
    loadId.cand++;
    setTrack("ref", "reference.srt", demoRef);
    setTrack("cand", "drift.vtt", "WEBVTT\n\narrival\n00:01.300 --> 00:03.610 align:start\n欢迎来到陶艺工作室。\n\nshaping\n00:04.450 --> 00:06.550\n慢慢把陶土捏成碗形。\n\nwheel\n00:07.600 --> 00:10.225\n让转盘保持匀速。\n");
    run();
    if (result) {
      $("useAnchors").checked = true;
      prepareShift();
      $("shiftPreview").hidden = false;
      $("shiftBtn").setAttribute("aria-expanded", "true");
      text("shiftBtn","收起复查");
      runPreview();
      $("shiftPreview").scrollIntoView({block:"nearest"});
    }
  };
  $("dualDemo").onclick = () => {
    loadId.ref++;
    loadId.cand++;
    setTrack("ref", "dual-en.srt", demoRef);
    setTrack("cand", "dual-zh.vtt", dualZh);
    run();
    if (result) {
      $("dualPanel").open = true;
      $("dualPanel").scrollIntoView({ block: "nearest" });
    }
  };
  $("sampleBtn").onclick = () => {
    loadId.ref++;
    loadId.cand++;
    setTrack("ref", "workshop-reference.srt", demoRef);
    setTrack("cand", "workshop-delivery.srt", demoCand);
    run();
  };
})();
