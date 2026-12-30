(() => {
  const $ = id => document.getElementById(id), C = window.CueForge;
  let reference = null, candidate = null, result = null;
  const demoRef = `1\n00:00:01,000 --> 00:00:03,200\nWelcome to the workshop.\n\n2\n00:00:04,000 --> 00:00:06,000\nWe will shape the clay slowly.\n\n3\n00:00:07,000 --> 00:00:09,500\nKeep the wheel steady.\n`;
  const demoCandidate = `1\n00:00:01,420 --> 00:00:03,000\nWelcome to the workshop.\n\n2\n00:00:04,700 --> 00:00:06,700\nWe will shape the clay slowly.\n\n3\n00:00:08,000 --> 00:00:08,400\nKeep the wheel steady.\n\n4\n00:00:08,300 --> 00:00:10,000\nA note from the studio.\n`;
  function setTrack(which, file, text) {
    try {
      const track = C.parse(text, file?.name || (which === "ref" ? "reference.srt" : "delivery.srt"));
      if (which === "ref") reference = track; else candidate = track;
      $(which + "Name").textContent = track.name + " · " + track.cues.length + " cues";
      $(which + "Drop").classList.add("ready");
      syncButton();
    } catch (err) { alert("无法读取字幕：" + err.message); }
  }
  function readFile(which, file) { const reader = new FileReader(); reader.onload = () => setTrack(which, file, reader.result); reader.readAsText(file); }
  ["ref", "cand"].forEach(which => {
    const input = $(which + "File"), drop = $(which + "Drop");
    input.onchange = () => input.files[0] && readFile(which, input.files[0]);
    ["dragenter", "dragover"].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.add("drag"); }));
    ["dragleave", "drop"].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.remove("drag"); }));
    drop.addEventListener("drop", ev => { const file = ev.dataTransfer.files[0]; if (file) readFile(which, file); });
  });
  function syncButton() { $("runBtn").disabled = !(reference && candidate); }
  function ms(ms) { return ms == null ? "—" : (ms >= 0 ? "+" : "") + Math.round(ms) + " ms"; }
  function run() {
    result = C.analyze(reference, candidate, { maxDrift: Number($("maxDrift").value), maxCps: Number($("maxCps").value), minGap: Number($("minGap").value) });
    $("emptyState").hidden = true; $("report").hidden = false;
    $("reportTitle").textContent = candidate.name + " · 检查结果";
    const s = result.stats;
    $("stats").innerHTML = [[s.reference,"参考 cues"],[s.candidate,"交付 cues"],[s.paired,"已配对"],[s.errors,"错误","bad"],[s.warnings,"警告","warn"]].map(([n,label,cl]) => `<div class="stat ${cl || ""}"><b>${n}</b><span>${label}</span></div>`).join("");
    $("pairHint").textContent = `中位偏移 ${ms(s.medianOffset)} · P90 ${ms(s.p90AbsOffset)}`;
    $("findingCount").textContent = `${s.errors} 错误 · ${s.warnings} 警告`;
    renderTimeline(); renderFindings(); $("shiftPreview").hidden = true;
  }
  function renderTimeline() {
    const max = Math.max(reference.cues.at(-1)?.end || 1, candidate.cues.at(-1)?.end || 1);
    $("timeline").innerHTML = result.rows.map(row => {
      const r = row.reference, c = row.candidate, flag = row.issue || (c && Math.abs(c.start - r.start) > Number($("maxDrift").value) ? "flag" : "");
      const left = x => `${(x.start / max * 100).toFixed(2)}%`, width = x => `${Math.max(.5, (x.end - x.start) / max * 100).toFixed(2)}%`;
      return `<div class="pair ${flag === "missing" ? "missing" : ""} ${flag ? "flag" : ""}"><span class="pair-time">${r ? C.formatTime(r.start).slice(3, 8) : "extra"}</span><div class="bars">${r ? `<i class="bar ref" style="left:${left(r)};width:${width(r)}"></i>` : ""}${c ? `<i class="bar cand" style="left:${left(c)};width:${width(c)}"></i>` : ""}</div><span class="pair-time">${c ? ms(c.start - (r?.start || c.start)) : "漏 cue"}</span></div>`;
    }).join("");
  }
  function renderFindings() {
    const empty = `<div class="finding"><code>PASS</code><div><b>没有发现问题</b><small>这两份字幕在当前阈值下可以交付。</small></div></div>`;
    $("findings").innerHTML = result.findings.length ? result.findings.map(f => `<div class="finding ${f.severity === "warn" ? "warn" : ""}"><code>${f.code}</code><div><b>${f.message}</b><small>${f.cue?.line ? `交付文件第 ${f.cue.line} 行` : ""}${f.value != null ? ` · ${typeof f.value === "number" ? Math.round(f.value) : f.value}` : ""}</small></div></div>`).join("") : empty;
  }
  function download(name, content, type = "application/json") { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  $("runBtn").onclick = run;
  $("jsonBtn").onclick = () => download("cueforge-report.json", C.report(result));
  $("csvBtn").onclick = () => download("cueforge-findings.csv", "severity,code,line,message\n" + result.findings.map(f => [f.severity, f.code, f.cue?.line || "", `"${f.message.replaceAll('"', '""')}"`].join(",")).join("\n"), "text/csv");
  $("shiftBtn").onclick = () => { const offset = Math.round(result.stats.medianOffset || 0); $("shiftText").textContent = `将交付轨整体平移 ${ms(-offset)}，原文件不会改变。`; $("shiftPreview").hidden = false; $("downloadShift").onclick = () => download("cueforge-shifted." + candidate.format, C.serialize(candidate, -offset), "text/plain"); };
  $("sampleBtn").onclick = () => { setTrack("ref", { name: "workshop-reference.srt" }, demoRef); setTrack("cand", { name: "workshop-delivery.srt" }, demoCandidate); run(); };
})();
