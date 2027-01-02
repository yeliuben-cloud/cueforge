"use strict";
const C=require("./core.js");
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
const fs=require("node:fs"), path=require("node:path");
const read=f=>fs.readFileSync(path.join(__dirname,"examples",f),"utf8");
const review=(a,b)=>C.analyze(C.parse(a),C.parse(b));
const demo=()=>review(read("reference.srt"),read("drift.vtt"));
const srt=(starts,d=750)=>starts.map(ms=>"99\n"+C.formatTime(ms)+" --> "+C.formatTime(ms+d)+"\nprivate\n").join("\n");
const cli=(...args)=>spawnSync(process.execPath,["cli.cjs","examples/reference.srt",...args],{cwd:__dirname,encoding:"utf8"});
const align=["examples/drift.vtt","--anchors","1:1","3:3"];
test("sample removes clock drift without leaking dialogue or cue labels",()=>{
  const p=C.previewAnchors(demo(),"1:1","3:3");
  assert.equal(p.format,"cueforge-anchors/1");
  assert.equal(p.before.medianOffset,450);
  assert.equal(p.after.medianOffset,0);
  assert.equal(p.after.p90AbsOffset,0);
  assert.equal(p.after.warnings,0);
  assert.equal(p.outside,1);
  assert.equal(p.shiftMs,null);
  const out=C.shiftedCopy(p);
  assert.match(out,/00:01.000 --> 00:03.200 align:start/);
  assert.match(out,/00:07.000 --> 00:09.500/);
  assert.match(out,/欢迎/);
  assert.doesNotMatch(JSON.stringify(p)+C.previewCsv(p),/欢迎|arrival|workshop/);
  assert.match(C.previewCsv(p),/delivery1,reference1/);
});
test("positions need not match, repeated labels and CRLF survive extrapolation",()=>{
  const from="\uFEFF"+srt([800,2000,4000,6000]).trimEnd().replaceAll("\n","\r\n");
  const r=review(srt([1500,2500,3500]),from);
  const p=C.previewAnchors(r,"2:1","3:3");
  assert.equal(p.blocked,null);
  const out=C.shiftedCopy(p);
  assert.ok(out.startsWith("\uFEFF99\r\n"));
  assert.ok(out.endsWith("private"));
  assert.deepEqual(C.parse(out).cues.map(c=>c.start),[300,1500,3500,5500]);
  assert.equal(p.outside,3);
});
test("a negative extrapolation is blocked, never clamped",()=>{
  const p=C.previewAnchors(review(srt([100,1100]),srt([0,1500,2500])),"2:1","3:2");
  assert.equal(p.blocked,"negative-time");
  assert.throws(()=>C.shiftedCopy(p),/no-copy/);
});
test("reject degenerate anchors, invalid positions and collapsed durations",()=>{
  for(const pair of [["0:1","2:2"],["1:1","3:4"],["NaN","3:3"],["1:1","1:2"],["2:2","1:3"],["2:2","3:1"]])
    assert.throws(()=>C.previewAnchors(demo(),...pair),/anchor/);
  assert.throws(()=>C.previewAnchors(review(srt([0,500]),srt([0,500])),"1:1","2:2"),/same-anchors/);
  assert.throws(()=>C.previewAnchors(review(srt([0,0]),srt([0,500])),"1:1","2:2"),/anchor-order/);
  assert.equal(C.previewAnchors(review(srt([0,1],1),srt([0,1000],1)),"1:1","2:2").blocked,"collapsed-cue");
});
test("round to nearest millisecond once, including exact halves",()=>{
  const p=C.previewAnchors(review(srt([1000,2000]),srt([2000,2001,4000],2)),"1:1","3:2");
  assert.equal(p.blocked,null);
  assert.deepEqual(C.parse(C.shiftedCopy(p)).cues.map(c=>c.start),[1000,1001,2000]);
});
test("90 maps give exact anchor timestamps and correct rounded intermediate values",()=>{
  for(let i=1;i<=90;i++){
    const a=1000+i, b=8100+5*i;
    const p=C.previewAnchors(review(srt([a,b]),srt([200,2333,8200])),"1:1","3:2");
    const result=C.parse(C.shiftedCopy(p)).cues;
    assert.deepEqual(result.map(c=>c.start),[a,Math.round(a+2133*(b-a)/8000),b]);
  }
});
test("CLI reports and explicit aligned copy match the shared implementation",()=>{
  const p=C.previewAnchors(demo(),"1:1","3:3");
  const json=cli(...align,"--format","json");
  assert.equal(json.status,0,json.stderr);
  assert.deepEqual(JSON.parse(json.stdout),p);
  assert.equal(cli(...align,"--format","aligned").stdout,C.shiftedCopy(p));
  assert.equal(cli(...align,"--format","csv").stdout,C.previewCsv(p));
  const strict=cli(...align,"--strict","--format","aligned");
  assert.equal(strict.status,1);
  assert.equal(strict.stdout,"");
});
test("no subtitle text on errors or incompatible options",()=>{
  for(const args of [["examples/drift.vtt","--format","aligned"],[...align,"--shift-ms","0"],[...align,"--rate","24","25"],
    [...align,"--preview-shift"],[...align,"--format","bilingual"],["examples/drift.vtt","--anchors","1:1","9:6"]]){
    const out=cli(...args);
    assert.equal(out.status,2,out.stderr);
    assert.equal(out.stdout,"");
  }
  const blocked=cli("examples/delivery.vtt","--anchors","1:1","3:3","--format","aligned");
  assert.equal(blocked.status,1);
  assert.equal(blocked.stdout,"");
});
