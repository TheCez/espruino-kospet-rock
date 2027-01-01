// Bangle.js HRM API (firmware/runtime/C16HRM.js) on the upstream engine with the native driver faked (hrs-fake.js).
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { engineAvailable, runApp } from "../src/simulator/engine.js";
import { fakeHrs } from "./hrs-fake.js";

before(() => { if (!engineAvailable()) execFileSync("bash", ["tools/build_host_espruino.sh"], { stdio: "inherit" }); });
const modules = ["C16Compat", "C16Launcher", "C16Battery", "C16Smart", "C16Apps", "C16GraphicsMode", "C16Widgets", "C16HRM"]
  .map(n => ({ name: n, content: readFileSync(new URL(`../firmware/runtime/${n}.js`, import.meta.url), "utf8"), encoding: "utf8" }));
const realErrors = run => run.errors.filter(e => !/Analog is not supported|accelRd|touchRd/.test(e));
// real-time runs of up to 30 s: side by side
describe("C16HRM", { concurrency: 4 }, () => {
// Heart rate (user request 2026-11-15): the Bangle.js HRM API on the HRS3603, through Bangle.c16i2cRd/Wr.
test("C16HRM: Bangle.setHRMPower gives HRM events with the right bpm and puts the sensor to sleep", async () => {
  const app = `${fakeHrs()}require("C16HRM").install();global.hrm=[];Bangle.on("HRM",function(h){hrm.push(h.bpm);});global.on=Bangle.setHRMPower(1,"t");`;
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 20000, steps: [
    { at: 9000, action: "eval", code: "[on,Bangle.isHRMOn(),hrm.length,hrm[hrm.length-1],hrsW.length]" },
    { at: 9100, action: "eval", code: "Bangle.setHRMPower(0,'t');[Bangle.isHRMOn()]" },
    { at: 9300, action: "eval", code: "[hrsW.slice(-3)]" },
  ] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [on, isOn, count, bpm, writes] = run.evals[0];
  assert.equal(on, true); assert.equal(isOn, true); assert.equal(writes, 41, "stock register sequence");
  assert.ok(count >= 1 && bpm === 75, `${bpm} after ${count} events`);
  assert.deepEqual(run.evals[1], [false]);
  assert.deepEqual(run.evals[2], [[[0x01, 1], [0x02, 1], [0x1a, 0x13]]], "SDK sleep sequence");
});
test("Heart Rate app runs with the sensor and receives bpm", async () => {
  const app = `${fakeHrs()}require("C16HRM").install();global.got=0;Bangle.on("HRM",function(h){if(h.bpm&&h.rate)got=h.bpm;});require("C16Launcher").heart();`;
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 20000, steps: [{ at: 9000, action: "eval", code: "[got,Bangle.isHRMOn()]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.ok(run.evals[0][0] >= 65 && run.evals[0][0] <= 85 && run.evals[0][1], JSON.stringify(run.evals));
});
// User requests 2026-12/2027-01: a watch off the wrist must not keep measuring; look again only after it moves.
test("C16HRM: off the wrist the light goes out after 5 s, stays out while still, one look after movement", async () => {
  const app = `${fakeHrs()}hrsF.worn=false;require("C16HRM").install();global.ev=[];Bangle.on("HRM",function(h){ev.push([h.bpm,h.worn]);});Bangle.setHRMPower(1,"t");`;
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 45000, steps: [
    { at: 6500, action: "eval", code: "[hrsF.log,ev,hrsW.slice(-3),Bangle.isHRMOn()]" },
    { at: 19000, action: "eval", code: "var l=hrsF.log.slice();hrsF.moved=true;[l]" },
    { at: 20500, action: "eval", code: "[hrsF.log]" },
    { at: 25500, action: "eval", code: "var l=hrsF.log.slice();hrsF.worn=true;[l]" },
    { at: 25600, action: "eval", code: "Bangle.setHRMPower(0,'t');var W=hrsW.length;hrsF.log=[];hrsF.moved=false;Bangle.setHRMPower(1,'t');[hrsF.log,hrsW.length-W]" },
    { at: 25700, action: "eval", code: "hrsF.moved=true;1" },
    { at: 28500, action: "eval", code: "[hrsF.log]" },
  ] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [[1, 2], [[0, false]], [[0x01, 1], [0x02, 1], [0x1a, 0x13]], true], "resting after 5 s, still 'on' for the app");
  assert.deepEqual(run.evals[1], [[1, 2]], "no look while the watch lies still");
  assert.deepEqual(run.evals[2], [[1, 2, 1]], "a look after it moved");
  assert.deepEqual(run.evals[3], [[1, 2, 1, 2]], "a short one: 2 s without contact");
  assert.deepEqual(run.evals[4], [[2], 2], "asked again where it was put down: no light at all");
  assert.deepEqual(run.evals[6], [[2, 1]], "picked up: measures at once, without the 10 s");
});
test("C16HRM: contact without a pulse on a still watch (on a table) ends after 25 s; a worn one goes on", async () => {
  const app = `${fakeHrs()}hrsF.bpm=0;require("C16HRM").install();Bangle.c16healthBpm=function(b,c){global.hb=b;};Bangle.setHRMPower(1,"t");`;
  const at = (bpm) => runApp({ files: [...modules, { name: "t.app.js", content: app.replace("hrsF.bpm=0", `hrsF.bpm=${bpm}`) }], main: "t.app.js", timeoutMs: 45000, steps: [
    { at: 24000, action: "eval", code: "[hrsF.log]" }, { at: 28000, action: "eval", code: "[hrsF.log,global.hb||0]" }] });
  const [table, wrist] = await Promise.all([at(0), at(61)]);
  assert.deepEqual(table.evals, [[[1]], [[1, 2], 0]], table.raw.slice(-800));
  assert.deepEqual(wrist.evals, [[[1]], [[1], 61]], "health tracking gets the bpm (patch 0010)");
});
test("C16HRM: a steady pulse reaches confidence 90 (the Health app stops there)", async () => {
  const app = `${fakeHrs()}require("C16HRM").install();global.ev=[];Bangle.on("HRM",function(h){ev.push(h.confidence);});Bangle.setHRMPower(1,"t");`;
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 20000, steps: [{ at: 11600, action: "eval", code: "ev" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0].slice(0, 3), [70, 70, 90], "three agreeing estimates");
});
// After an app switch the chip could stay lit with nothing reading it (hardware 2026-11-15): settle() sleeps it, but
// never one that is in use, and never an unidentified device.
test("C16HRM.settle sleeps an unused identified sensor, leaves a running one and unknown devices alone", async () => {
  const app = `${fakeHrs()}var H=require("C16HRM");H.install();H.settle();var a=hrsW.splice(0);Bangle.setHRMPower(1,"t");var n=hrsW.length;H.settle();` +
    `global.r=[a.length>0,hrsW.length==n,Bangle.isHRMOn()];`;
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 300, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [true, true, true]);
  const run2 = await runApp({ files: [...modules, { name: "t.app.js", content: `${fakeHrs(0x42)}require("C16HRM").settle();global.r=[hrsW.length];` }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 300, action: "eval", code: "r" }] });
  assert.deepEqual(run2.evals[0], [0], "unidentified device untouched");
});
test("C16HRM.record writes raw samples to c16hr.csv and switches the sensor off", async () => {
  const app = `${fakeHrs()}var H=require("C16HRM");H.install();H.record(1,function(){global.done=1;});`;
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 2500, action: "eval", code: "var f=require('Storage').open('c16hr.csv','r'),n=0,l;while((l=f.readLine())!==undefined)n++;[global.done,n,Bangle.isHRMOn()]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [1, 16, false]);
});
test("C16HRM refuses an unidentified device at 0x44", async () => {
  const app = `${fakeHrs(0x42)}require("C16HRM").install();global.r=[Bangle.setHRMPower(1,"t"),Bangle.isHRMOn(),hrsW.length,Bangle.getHealthStatus().bpm];`;
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 300, action: "eval", code: "r" }] });
  assert.deepEqual(run.evals[0], [false, false, 0, 0], "getHealthStatus().bpm is a number (faces printed NaN)");
});
});
