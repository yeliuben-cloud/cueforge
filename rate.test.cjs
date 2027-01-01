"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs"), path = require("node:path");
const C = require("./core.js");
const tracks = ["examples/clock-25.srt","examples/clock-24.vtt"];
const read = name => fs.readFileSync(path.join(__dirname,name),"utf8");
const sample = () => C.analyze(...tracks.map(file => C.parse(read(file),file)));
const single = (start,end) => C.parse("1\n"+C.formatTime(start)+" --> "+C.formatTime(end)+"\nPrivate cue\n");
const rate = {from:24,to:25};
function play(t,change=rate,shift=null) {
  return C.previewShift(C.analyze(t,t),shift,change);
}
function cli(args,code=0){
  const r = spawnSync(process.execPath,["cli.cjs",...tracks,...args],
    {cwd:__dirname,encoding:"utf8",timeout:12000,windowsHide:true});
  assert.equal(r.status,code,r.stderr);
  if (code===2) { assert.equal(r.stdout,""); assert.ok(r.stderr); }
  return r.stdout;
}
test("the clock example aligns every cue without using the original median",()=>{
  const result = sample(), snapshot=JSON.stringify(result);
  const p=C.previewShift(result,null,rate);
  assert.equal(p.blocked,null);
  assert.equal(p.mode,"rate");assert.equal(p.suggestedMs,null);assert.equal(p.shiftMs,0);
  assert.deepEqual(p.range,{firstBefore:10000,firstAfter:9600,endBefore:32500,endAfter:31200});
  assert.deepEqual([p.before.paired,p.after.paired,p.before.medianOffset,p.after.medianOffset],[3,3,1000,0]);
  assert.equal(p.after.warnings,0);assert.equal(p.after.errors,0);
  assert.deepEqual(p.pairChanges,[]);assert.deepEqual(p.alerts,[]);
  assert.equal(JSON.stringify(result),snapshot);
  assert.doesNotMatch(JSON.stringify(p)+C.previewCsv(p),/doors|platform|clock|\.srt|\.vtt|align:start/);
});
test("fractional rates use the exact ratio, even over an hour",()=>{
  const ntsc={from:"24000/1001",to:"24"};
  const p=play(single(3603600,3605602),ntsc);
  assert.deepEqual(p.rate,{from:ntsc.from,to:"24",numerator:1000,denominator:1001});
  assert.equal(p.range.firstAfter,3600000);
  assert.equal(p.range.endAfter,3602000);
  assert.equal(C.rateChange("30000/1001","60000/1001").denominator,2);
  const b=play(single(3600000,3602000),{from:24,to:"24000/1001"});
  assert.equal(b.range.firstAfter,3603600);
});
test("round half milliseconds upward once, then apply the signed shift",()=>{
  const p=play(single(3,2003),{from:24,to:48},100);
  assert.equal(p.range.firstAfter,102);assert.equal(p.range.endAfter,1102);
  const a=play(single(1000,3000),rate,-200);
  assert.equal(a.range.firstAfter,760);
  assert.equal(a.range.endAfter,2680);
});
test("retiming changes only timestamp spans and expands short WebVTT hours when needed",()=>{
  const source="\uFEFFWEBVTT\r\n\r\nNOTE demo\n\nabc\r\n59:59.000 --> 59:59.500 align:start\r\n<i>文</i>";
  const t=C.parse(source,"private.vtt");
  const p=play(t,{from:25,to:24});
  const copy=C.shiftedCopy(p);
  assert.equal(copy,source.replace("59:59.000","01:02:28.958").replace("59:59.500","01:02:29.479"));
  assert.equal(C.serialize(t),source);
  assert.throws(()=>C.shiftedCopy(JSON.parse(JSON.stringify(p))),/no-copy/);
});
test("invalid combinations, collapsed durations, unsafe ranges and inline stamps block copies",()=>{
  for(const bad of [{from:25,to:25},{from:0,to:24},{from:"23.976",to:25},{from:24}]) {
    assert.throws(()=>play(single(0,3),bad),/bad-rate/);
  }
  const embedded=C.parse("WEBVTT\n\n00:01.000 --> 00:02.000\n<00:01.400>word","v.vtt");
  for(const [p,problem] of [
    [play(single(1,2),{from:24,to:48}),"collapsed-cue"],
    [play(single(1000,2000),rate,-961),"negative-time"],
    [play(single(0,2000),rate,Number.MAX_SAFE_INTEGER),"bad-shift"],
    [play(embedded),"inline-time"],[play(C.parse("bad")),"invalid-track"]
  ]){assert.equal(p.blocked,problem);assert.throws(()=>C.shiftedCopy(p),/no-copy/);}
});
test("every supported pair agrees with independent rational rounding over varied times",()=>{
  for(const a of C.frameRates)for(const b of C.frameRates){
    if(a===b)continue;
    const [s,d=1]=a.split("/").map(Number), [u,v=1]=b.split("/").map(Number);
    const rounded=t=>Number((2n*BigInt(t)*BigInt(s*v)+BigInt(d*u))/(2n*BigInt(d*u)));
    for(const t of [0,17,5005,13*3600000+131]){
      const p=play(single(t,t+1501),{from:a,to:b});
      assert.equal(p.range.firstAfter,rounded(t));assert.equal(p.range.endAfter,rounded(t+1501));
    }
  }
});
test("CLI reports the same conversion in JSON, CSV and summary and never writes tracks",()=>{
  const old=tracks.map(read), flags=["--rate","24","25"];
  const p=C.previewShift(sample(),null,rate);
  assert.deepEqual(JSON.parse(cli([...flags,"--format","json"])),p);
  assert.equal(cli([...flags,"--format","csv"]),C.previewCsv(p));
  assert.match(cli(flags),/Last end: 32500 -> 31200 ms/);
  assert.match(cli([...flags,"--strict"],1),/warnings\t2 -> 0/);
  assert.equal(JSON.parse(cli([...flags,"--shift-ms","100","--format","json"])).range.firstAfter,9700);
  assert.deepEqual(tracks.map(read),old);
});
test("CLI rejects a partial rate specification and conflicts with automatic shift",()=>{
  for(const flags of [["--rate","24"],["--rate","60","60"],["--rate","bad","48"],
    ["--rate","24","25","--preview-shift"],["--rate","24","25","--rate","25","24"]])cli(flags,2);
});
