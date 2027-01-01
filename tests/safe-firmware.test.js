// Host check of the C16_SAFE boot code and status screen on the upstream engine (emulated, not the Rock):
// the jsbootcode string must parse and run, start() must draw without exceptions, and the DFU paths must
// call the GPREGRET helper. Hardware the Linux engine lacks (GPIO, SPI1, ADC, BTN2, lcd_spi_unbuf) is stubbed.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { engineAvailable, runApp } from "../src/simulator/engine.js";

before(() => { if (!engineAvailable()) execFileSync("bash", ["tools/build_host_espruino.sh"], { stdio: "inherit" }); });
const root = new URL("../", import.meta.url).pathname;
const board = readFileSync(`${root}firmware/board/C16_SAFE.py`, "utf8");
const bootcode = board.match(/'jsbootcode': '([^']*)'/)[1]; // single-quoted Python literal, no escapes inside
const module = { name: "C16Safe", content: readFileSync(`${root}firmware/runtime/C16Safe.js`, "utf8"), encoding: "utf8" };
const stubs = [
  "global.peek32=function(a){return a==0x40000520?0x93:2;};global.dfuCalls=0;global.poke32=function(a,v){global.poked=[a,v];};E.reboot=function(){global.dfuCalls++;};",
  "global.wdt=[];E.enableWatchdog=function(t,a){global.wdt.push([t,a]);};E.kickWatchdog=function(){};", // host has no WDT
  "SPI1.setup=SPI1.write=function(){};global.analogRead=function(){return 0.6;};",
  "global.digitalPulse=global.pinMode=global.setWatch=function(){};global.BTN2=D2;",
  "global.lcd_spi_unbuf={connect:function(){var b=Graphics.createArrayBuffer(240,280,16);b.flip=function(){};return b;}};",
  "Pin.prototype.set=Pin.prototype.reset=Pin.prototype.write=function(){};Pin.prototype.read=function(){return 1;};", // host GPIO
  // start() clears all timers on the watch (leftover Storage intervals); here that would kill the harness's step timers.
  "var ci=clearInterval,ct=clearTimeout;global.clearInterval=function(i){if(i!==undefined)return ci(i);};global.clearTimeout=function(i){if(i!==undefined)return ct(i);};", // only the no-argument form is ignored
  "g=undefined;",
].join("");

test("C16_SAFE jsbootcode parses; status screen draws; dfu() sets GPREGRET=1 and reboots", async () => {
  const app = `${stubs}${bootcode}E.emit("init");`;
  const run = await runApp({ files: [module, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "[typeof global.dfu, g&&g.getWidth(), g&&g.getHeight(), require('C16Safe').enterDFU&&1]" },
    { at: 1300, action: "eval", code: "require('C16Safe').enterDFU()" },
    { at: 1900, action: "eval", code: "[global.poked, global.dfuCalls]" },
  ] });
  assert.deepEqual(run.errors.filter(e => !/Analog is not supported/.test(e)), [], run.raw.slice(-2000));
  assert.deepEqual(run.evals[0], ["function", 240, 280, 1], JSON.stringify(run.evals) + run.raw.slice(-800));
  assert.deepEqual(run.evals[2], [[0x4000051c, 1], 1], "enterDFU -> poke32(GPREGRET,1) + E.reboot()");
});

// Jeffmer's real .boot0 (in the user's Storage today) switches to manual kicking and leaves a dummy 8x8 g;
// the init handler must re-arm auto-kick after it and C16Safe must still take the 240x280 display.
test("C16_SAFE survives old Jeffmer .boot0: auto watchdog re-armed, display taken over", async () => {
  const jeffBoot0 = readFileSync(`${root}references/jeffmer/apps/boot/boot0.js`, "utf8");
  const app = `${stubs}${bootcode}try{${jeffBoot0}}catch(e){}E.emit("init");`;
  const run = await runApp({ files: [module, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "[global.wdt[global.wdt.length-1], g.getWidth(), g.getHeight()]" },
  ] });
  assert.deepEqual(run.errors.filter(e => !/Analog is not supported/.test(e)), [], run.raw.slice(-2000));
  assert.deepEqual(run.evals[0], [[5, true], 240, 280], JSON.stringify(run.evals));
});

// Fake I2C bus: CST816S at 0x15 (id 0xb5, fw 0x02, gesture registers), SC7A20 at 0x18 (id 0x11, z = +1 g).
test("C16_SAFE hardware page: touch and accelerometer IDs, gestures, accel scale, buzz bounded", async () => {
  const i2c = "global.wr=[];global.pulses=[];global.I2C=function(){var reg=0;this.setup=function(){};" +
    "this.writeTo=function(a,r,v){reg=r;if(v!==undefined)global.wr.push([a,r,v]);};" +
    "this.readFrom=function(a,n){if(a==0x44)return [0x23];if(a==0x15){if(reg==0xa7)return [0xb5];if(reg==0xa9)return [2];return global.touchRegs;}" +
    "if(reg==0x0f)return [0x11];return [0,0,0x80,0x00,0x80,0x3e];};};" + // x=0, y=0x0080>>4=8 mg, z=0x3e80>>4=1000 mg
    "global.touchRegs=[0,1,0,120,0,140];";
  const app = `${stubs}${i2c}global.digitalPulse=function(p,v,ms){global.pulses.push([String(p),v,ms]);};${bootcode}E.emit("init");`;
  const run = await runApp({ files: [module, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "require('C16Safe').page(1);var S=require('C16Safe');[S.hw.touch,S.hw.acc,S.hw.hr,global.wr]" },
    { at: 1300, action: "eval", code: "var S=require('C16Safe');global.touchRegs=[11,0,0,10,1,4];S.onTouch();[S.hw.gest,S.hw.tx,S.hw.ty,global.pulses.filter(function(p){return p[0]=='D6';})]" },
    { at: 1400, action: "eval", code: "var S=require('C16Safe');S.hw.xyz=null;global.touchRegs=[4,0,0,1,0,1];S.onTouch();S.hw.gest" },
    { at: 1500, action: "eval", code: "var r=report();[r.touch,r.gest,r.xy,r.accel,r.xyz,r.hr,r.bat,typeof sensorLog]" },
  ] });
  assert.deepEqual(run.errors.filter(e => !/Analog is not supported/.test(e)), [], run.raw.slice(-2000));
  assert.deepEqual(run.evals[0], ["id b5 fw 02", "id 11", "id 23 HRS3603", [[0x15, 0xec, 1], [0x15, 0xfa, 0x11], [0x18, 0x20, 0x47], [0x18, 0x21, 0], [0x18, 0x22, 0], [0x18, 0x23, 0x88], [0x44, 1, 1], [0x44, 2, 1], [0x44, 0x1a, 0x13]]], JSON.stringify(run.evals));
  assert.deepEqual(run.evals[1], ["double", 10, 260, [["D6", 0, 80]]], "double tap -> one bounded 80 ms buzz");
  assert.equal(run.evals[2], "right");
  assert.deepEqual(run.evals[3], ["id b5 fw 02", "right", [1, 1], "id 11", [0, 0.008, 1], "id 23 HRS3603", 4.2, "function"]);
  assert.ok(!run.raw.includes("0xe5") && !/writeTo\(0x15, *0xe5/.test(module.content), "touch never put into deep sleep");
});

test("C16_SAFE accelerometer conversion: 1 mg/LSB, signed", () => {
  // Same arithmetic as readAccel() in C16Safe.js.
  const conv = (lo, hi) => { const v = lo | (hi << 8); return (v > 32767 ? v - 65536 : v) / 16000; };
  assert.equal(conv(0x80, 0x3e), 1);
  assert.equal(conv(0x80, 0xc1), -1);
});

test("C16_SAFE heart rate: ID-gated SDK enable sequence, 40 ms sampling, bpm from a periodic signal, bounded stop", async () => {
  const i2c = "global.wr=[];global.hrId=0x23;global.I2C=function(){var reg=0,n=0;this.setup=function(){};" +
    "this.writeTo=function(a,r,v){reg=r;if(v!==undefined&&a==0x44)global.wr.push([r,v]);};" +
    "this.readFrom=function(a,k){if(a==0x44){if(reg==0)return [global.hrId];n++;var v=100000+Math.round(5000*Math.sin(2*Math.PI*n/20));" + // 20 samples = 75 bpm
    "return [v&255,(v>>8)&255,v>>16,0,0,0];}if(a==0x15)return reg==0xa7?[0xb5]:[0,0,0,0,0,0];return [0x11,0,0,0,0,0];};};";
  const app = `${stubs}${i2c}${bootcode}E.emit("init");`;
  const run = await runApp({ files: [module, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 20000, steps: [
    { at: 1200, action: "eval", code: "var S=require('C16Safe');S.page(1);S.hrStart();[S.hw.hr,global.wr.length]" },
    { at: 7500, action: "eval", code: "var S=require('C16Safe');S.hrStop();[global.wr.slice(0,3),global.wr.slice(-2)]" },
    { at: 7700, action: "eval", code: "[global.wr.slice(-1),require('C16Safe').bpm((function(){var b=[];for(var i=0;i<128;i++)b.push(Math.sin(2*Math.PI*i/20));return b;})())]" },
  ] });
  assert.deepEqual(run.errors.filter(e => !/Analog is not supported/.test(e)), [], run.raw.slice(-2000));
  assert.deepEqual(run.evals[0], ["id 23 HRS3603", 31], "SDK sleep (3 writes) after the ID check, then 28 SDK enable writes");
  assert.deepEqual(run.evals[1], [[[0x01, 1], [0x02, 1], [0x1a, 0x13]], [[0x01, 1], [0x02, 1]]], "sleep at start; phases off at stop");
  assert.deepEqual(run.evals[2], [[[0x1a, 0x13]], 75], "sleep written 50 ms after stop; 20-sample period = 75 bpm");
});

test("C16_SAFE heart rate never writes to an unidentified device at 0x44", async () => {
  const i2c = "global.wr=[];global.I2C=function(){this.setup=function(){};this.writeTo=function(a,r,v){if(v!==undefined&&a==0x44)global.wr.push([r,v]);};this.readFrom=function(){return [0x42,0,0,0,0,0];};};";
  const run = await runApp({ files: [module, { name: "t.app.js", content: `${stubs}${i2c}${bootcode}E.emit("init");` }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "var S=require('C16Safe');S.hrStart();[S.hw.hr,global.wr.length]" },
  ] });
  assert.deepEqual(run.evals[0], ["id 42 unknown", 0]);
});

// Hardware 2026-11-15: poke32(0x40000400,...) (POWER.RESETREAS) at module load hung the watch until a watchdog reset.
// POWER belongs to the SoftDevice; the module may only read it. GPREGRET for DFU goes through the boot code's dfu().
test("C16Safe.js never writes registers directly", () => {
  assert.ok(!/poke(8|16|32)\s*\(/.test(module.content.replace(/\/\/.*$/gm, "")), "no poke8/16/32 in C16Safe.js");
});

test("C16_SAFE touch IRQ flood guard switches touch off instead of filling the event queue", async () => {
  const i2c = "global.I2C=function(){var reg=0;this.setup=function(){};this.writeTo=function(a,r){reg=r;};this.readFrom=function(a){if(a==0x15)return reg==0xa7?[0xb4]:[5,1,0,9,0,9];return [0x11,0,0,0,0,0];};};";
  const run = await runApp({ files: [module, { name: "t.app.js", content: `${stubs}${i2c}${bootcode}E.emit("init");` }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "var S=require('C16Safe');for(var i=0;i<30;i++)S.onTouch();S.hw.touch" },
  ] });
  assert.match(run.evals[0], /IRQ flood: off$/);
});

test("C16_SAFE bpm(): 60 and 100 bpm synthetic pulses with noise and drift; flat signal gives 0", async () => {
  const sig = "function sig(per){var b=[];for(var i=0;i<128;i++)b.push(1e5+i*20+3000*Math.sin(2*Math.PI*i/per)+(((i*1103515245+12345)>>>16)%13-6)*40);return b;}" +
    "var flat=[];for(var i=0;i<128;i++)flat.push(1e5+i*50);";
  const run = await runApp({ files: [module, { name: "t.app.js", content: `${stubs}${sig}` }], main: "t.app.js", timeoutMs: 10000, steps: [
    { at: 500, action: "eval", code: "var B=require('C16Safe').bpm;[B(sig(25)),B(sig(15)),B(flat)]" },
  ] });
  assert.deepEqual(run.evals[0], [60, 100, 0], JSON.stringify(run.evals) + run.raw.slice(-500));
});

// Wrist-like: pulse ripple 600 on a 25000 drift ramp, sample noise +-60 as in the hardware hrLogs (still wrist) (hardware log 2026-11-15 had 62000..97000 raw).
test("C16_SAFE bpm(): finds the pulse under large drift (wearer still)", async () => {
  const sig = "function w(per){var b=[];for(var i=0;i<128;i++)b.push(62000+i*200+600*Math.sin(2*Math.PI*i/per)+(((i*1103515245+12345)>>>16)%13-6)*10);return b;}";
  const run = await runApp({ files: [module, { name: "t.app.js", content: `${stubs}${sig}` }], main: "t.app.js", timeoutMs: 10000, steps: [
    { at: 500, action: "eval", code: "var B=require('C16Safe').bpm;[B(w(25)),B(w(20)),B(w(15))]" },
  ] });
  assert.deepEqual(run.evals[0], [60, 75, 100], JSON.stringify(run.evals) + run.raw.slice(-500));
});

// Drag mode: one IRQ starts 20 Hz polling while points>0; release handles the gesture and re-arms the watch.
test("C16_SAFE touchMode(true): finger tracked while down, gesture on release, watch re-armed, IrqCtl 0x60", async () => {
  const i2c = "global.wr=[];global.watches=0;global.I2C=function(){var reg=0;this.setup=function(){};this.writeTo=function(a,r,v){reg=r;if(v!==undefined)global.wr.push([a,r,v]);};" +
    "this.readFrom=function(a){if(a==0x15)return reg==0xa7?[0xb4]:global.touchRegs;return [0x11,0,0,0,0,0];};};global.touchRegs=[0,1,0,50,0,60];";
  const app = `${stubs}${i2c}global.setWatch=function(){return ++global.watches;};global.clearWatch=function(){};${bootcode}E.emit("init");`;
  const run = await runApp({ files: [module, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "var S=require('C16Safe');S.page(1);[touchMode(true),global.wr.slice(-1)[0]]" },
    { at: 1300, action: "eval", code: "var w=global.watches;require('C16Safe').onTouchDrag();w" },
    { at: 1500, action: "eval", code: "var S=require('C16Safe');[S.hw.gest,S.hw.tx,S.hw.ty,global.watches]" },
    { at: 1600, action: "eval", code: "global.touchRegs=[3,0,0,90,0,100];1" },
    { at: 1800, action: "eval", code: "var S=require('C16Safe');[S.hw.gest,S.hw.tx,S.hw.ty,global.watches]" },
  ] });
  assert.deepEqual(run.errors.filter(e => !/Analog is not supported/.test(e)), [], run.raw.slice(-2000));
  assert.deepEqual(run.evals[0], ["drag", [0x15, 0xfa, 0x60]]);
  const w = run.evals[1];
  assert.deepEqual(run.evals[2], ["drag", 50, 60, w], "still down: tracking, no watch re-armed");
  assert.deepEqual(run.evals[4], ["left", 90, 100, w + 1], "released: gesture handled, watch re-armed once");
});

// Real wrist data (hardware hrLog 2026-11-15, still, ~75 bpm by eye: a sharp drop every ~20 samples).
test("C16_SAFE bpm() on the recorded wrist PPG: 75-79 bpm on the clean stretch", async () => {
  const rec = "global.rec=[76319,76239,76128,76060,75858,75415,75060,74739,74525,74405,74381,74104,73625,73028,72632,72264,72037,71841,71653,71738,71713,71655,71687,71756,71681,71819,71884,71855,72056,71873,71391,70846,70436,70165,69873,69731,69678,69624,69671,69680,69774,69871,70007,70168,70291,70400,70551,70660,70352,69910,69538,69283,69122,69030,68969,68978,68940,68896,68987,69082,69199,69312,69476,69615,69792,70009,70190,70438,70523,70265,69927,69761,69641,69528,69540,69518,69543,69619,69740,69822,69990,70138,70370,70561,70987,71226,71486,71768,72044,72085,71917,71792,71915,71956,72069,72170,72258,72369,72461,72602,72629,72855,73040,73216,73375,73528,73730,73912,74044,73919,73741,73628,73624,73566,73668,73714,73765,73805,73849,73967,74062,74144,74206,74390,74479,74602,74762,74874,74722,74482,74315,74176,74053,74158,74193,74204,74277,74319,74384,74469,74552,74660,74772,74878,74975,75127,75076,74823,74550,74364,74373];";
  const run = await runApp({ files: [module, { name: "t.app.js", content: `${stubs}${rec}` }], main: "t.app.js", timeoutMs: 10000, steps: [
    { at: 500, action: "eval", code: "var B=require('C16Safe').bpm;[B(rec.slice(0,128)),B(rec.slice(25,153))]" },
  ] });
  // 19-20 samples per beat at the nominal 25 Hz (this recording read at ~25 Hz with catch-up duplicates).
  assert.ok(run.evals[0].every(v => v >= 74 && v <= 80), JSON.stringify(run.evals) + run.raw.slice(-500));
});

test("C16_SAFE drag mode waits up to 400 ms after release for a late double-tap gesture", async () => {
  const i2c = "global.I2C=function(){var reg=0;this.setup=function(){};this.writeTo=function(a,r){reg=r;};" +
    "this.readFrom=function(a){if(a==0x15)return reg==0xa7?[0xb4]:global.touchRegs;return [0x11,0,0,0,0,0];};};global.touchRegs=[0,1,0,50,0,60];global.pulses=[];";
  const app = `${stubs}${i2c}global.setWatch=function(){return 1;};global.clearWatch=function(){};global.digitalPulse=function(p,v,ms){global.pulses.push(ms);};${bootcode}E.emit("init");`;
  const run = await runApp({ files: [module, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "touchMode(true);require('C16Safe').onTouchDrag();1" },
    { at: 1300, action: "eval", code: "global.touchRegs=[0,0,0,50,0,60];1" }, // finger up, gesture not decided yet
    { at: 1450, action: "eval", code: "global.touchRegs=[11,0,0,50,0,60];1" }, // double tap decided 150 ms later
    { at: 1700, action: "eval", code: "[require('C16Safe').hw.gest,global.pulses.filter(function(m){return m==80;}).length]" },
  ] });
  assert.deepEqual(run.evals[3], ["double", 1], JSON.stringify(run.evals));
});

// Second recording (hardware hrLog 2026-11-15 after the stall fix): 445 reads in 20 s = 22.25 Hz. Peak-to-peak median
// 17.5 samples. Every 128-sample window must give 17-19 samples per beat (no half-rate answers).
test("C16_SAFE bpm() on the second wrist recording: every window consistent, no half-rate", async () => {
  const rec = "global.rec=[83719,83649,83385,83218,83000,82812,82791,82698,82670,82597,82569,82525,82531,82519,82552,82567,82617,82632,82658,82787,82609,82391,82194,82050,81850,81805,81813,81768,81728,81703,81705,81712,81774,81873,81932,81985,82083,82086,81804,81573,81505,81412,81338,81294,81307,81310,81286,81271,81256,81374,81482,81533,81620,81694,81757,81646,81431,81191,81040,80892,80807,80744,80781,80781,80795,80805,80898,80950,81038,81108,81179,81317,81423,81450,81289,81090,80884,80769,80657,80594,80592,80466,80656,80696,80799,80915,81052,81162,81306,81404,81487,81582,81760,81742,81594,81440,81313,81299,81198,81218,81186,81283,81323,81332,81421,81507,81587,81712,81801,81922,82038,82159,82269,82329,82322,82178,82064,82000,81949,81943,82040,82013,81937,82030,82089,82182,82252,82352,82475,82560,82674,82889,82896,82787,82721,82632,82605,82584,82578,82638,82656,82655,82703,82687,82882,82953,83044,83106,83138,83292,82711,82711,82737,82802,82894,82949,82952,82943,83112,83215,83293,83403,83485,83465,83313,83109,82914,82888,82805,82791,82767,82770,82820,82852,82892,83045,83097,83212,83247,83367,83454,83543,83672,83668,83373,83292,83086,82873,82896,82863,82831,82840,82819,82848,82900,82914,82951,83055,83152,83209,82727,82678,82768,82648,82664,82625,82644,82682,82735,82780,82820,83034,83064,83168,83275,83379,83365,83153,82979,82843,82730,82660,82690,82769,82703,82701,82726,82751,82809,82901,82889,83009,83113,83174,83155,83262,83129,82913,82755,82645,82626,82603,82609,82557,82610,82616,82686,82680,82749,82828,82253,82240,82202,82227,82217,82280,82393,82464,82519,82652,82683,82800,82678,82459,82228,82086,81977,81887,81818,81855,81840,81864,81891,81905,81962,82020,82071,82098,82244,82347,82393,82192,81965,81759,81465,81506,81514,81499,81503,81463,81466,81510,81591,81670,81716,81822,81930,81975,81954,81748,81269,81339,81588,81666,81772,81872,81946,82029,81946,81726,81496,81465,81383,81385,81403,81389,81423,81446,81506,81468,81612,81725,81777,81821,81940,81970,82058,82008,81833,81653,81563,81479,81454,81490,81524,81490,81516,81560,81609,81694,81710,81978,82042,82156,82250,82370,82137,81955,81774,81718,81774,81891,82175,82233,82329,82408,82356,82089,81934,81824,81692,81644,81580,81596,81580,81585,81451,81585,81637,81723,81778,81884,81961,82042,82127,82253,82349,82338,82099,81824,81665,81646,81577,81633,81547,81620,81658,81653,81782,81851,81899,81979,82065,82154,82242,82328,82418,82449,82284,82030,81733,81712,82051,82149,82217,82320,82419,82447,82546,82572,82439,82271,82135,82006,82045,82078,82109,82104,82105,82127,82208,82243,82400,82504,82561,82650,82819,82779,82614,82452,82351,82291,82269,82255,82142,82335,82374,82385,82455,82526,82590,82677,82644,82803,82704];";
  const run = await runApp({ files: [module, { name: "t.app.js", content: `${stubs}${rec}` }], main: "t.app.js", timeoutMs: 20000, steps: [
    { at: 500, action: "eval", code: "var B=require('C16Safe').bpm,o=[];for(var s=0;s+128<=rec.length;s+=25)o.push(B(rec.slice(s,s+128),22.25));o" },
  ] });
  const lo = Math.round(60 * 22.25 / 19), hi = Math.round(60 * 22.25 / 17);
  assert.ok(run.evals[0].length == 13 && run.evals[0].every(v => v >= lo && v <= hi), JSON.stringify(run.evals));
});

test("C16_SAFE drag mode ignores the stale gesture left from the previous touch (tap, then double tap)", async () => {
  const i2c = "global.I2C=function(){var reg=0;this.setup=function(){};this.writeTo=function(a,r){reg=r;};" +
    "this.readFrom=function(a){if(a==0x15)return reg==0xa7?[0xb4]:global.touchRegs;return [0x11,0,0,0,0,0];};};global.touchRegs=[5,1,0,50,0,60];global.pulses=[];";
  const app = `${stubs}${i2c}global.setWatch=function(){return 1;};global.clearWatch=function(){};global.digitalPulse=function(p,v,ms){global.pulses.push(ms);};${bootcode}E.emit("init");`;
  const run = await runApp({ files: [module, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 1200, action: "eval", code: "touchMode(true);require('C16Safe').onTouchDrag();1" }, // register still says tap (5)
    { at: 1300, action: "eval", code: "global.touchRegs=[5,0,0,50,0,60];1" }, // lifted, stale tap still there
    { at: 1450, action: "eval", code: "global.touchRegs=[11,0,0,50,0,60];1" }, // chip decides double
    { at: 1700, action: "eval", code: "[require('C16Safe').hw.gest,global.pulses.filter(function(m){return m==80;}).length]" },
  ] });
  assert.deepEqual(run.evals[3], ["double", 1], JSON.stringify(run.evals));
});

// Hardware 2026-11-15: Bangle.js apps in enhanced/adaptive mode painted below the finger (touch not inverse-mapped).
test("C16Smart.touchMap inverts the drawing geometry (letterbox and adaptive)", async () => {
  const { runInNewContext } = await import("node:vm");
  const ctx = { exports: {} };
  runInNewContext(readFileSync(`${root}firmware/runtime/C16Smart.js`, "utf8"), ctx);
  const S = ctx.exports;
  for (const [mode, safe] of [["enhanced", 0], ["original", 0], ["adaptive", 1]]) {
    const G = S.geometry(mode, safe, 240, 280), T = S.touchMap(G);
    for (const v of [0, 30, 88, 150, 175]) { // drawing virtual v lands at physical ox+v*sx; touching there must give v back
      assert.equal(T.x(G.ox + v * G.sx), v, `${mode} x ${v}`);
      assert.equal(T.y(G.oy + v * G.sy), v, `${mode} y ${v}`);
    }
    assert.equal(T.y(0), 0); assert.equal(T.y(279), 175); // clipped to the 176 canvas
  }
});

// Espruino's parser is lenient (it accepted "a = b c = d"); hold the module to standard JS syntax.
test("C16Safe.js is valid standard JavaScript", () => {
  assert.doesNotThrow(() => new Function(module.content));
});

// Hardware video 2026-11-15: animated Bangle clocks banded in enhanced mode (every clear/redraw step visible).
// The runner's physical surface (__c16phys) sits outside the 12000-var budget, as the real panel does.
test("C16Smart enhanced mode is buffered: nothing reaches the panel mid-draw, the modified area after", async () => {
  const app = "global.before=__c16phys.getPixel(20,40);g.setColor('#f00').fillRect(10,10,20,20);global.midBox=__c16phys.getPixel(20,40);";
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", mode: "enhanced", timeoutMs: 8000, steps: [
    { at: 300, action: "eval", code: "[!!g.c16buffer, before, midBox, __c16phys.getPixel(20,40)]" },
  ] });
  assert.deepEqual(run.errors, [], run.raw.slice(-800));
  const [buffered, before, midDraw, after] = run.evals[0];
  assert.equal(buffered, true, "enhanced mode allocates a screen buffer");
  assert.equal(midDraw, before, "panel untouched while the app is still drawing");
  assert.equal(after, 0xF800, "red box copied to the panel after the drawing pass");
});

// Hardware 2026-11-15: text looked small, so a text-size factor was added. Hardware 2026-11-16: text above the width
// scale ran labels and menu options off screen, so the factor can shrink text but never exceed the layout scale.
test("C16Smart text size: fontScale shrinks app fonts but never exceeds the layout's width scale", async () => {
  const smart = { name: "C16Smart", content: readFileSync(`${root}firmware/runtime/C16Smart.js`, "utf8"), encoding: "utf8" };
  const app = "var S=require('C16Smart');function h(fs){var P=Graphics.createArrayBuffer(240,280,16,{msb:true});" +
    "var F=S.install('adaptive',P,{adaptiveSafe:true,fontScale:fs,buffered:false});F.setFont('Vector',20);return P.getFontHeight();}" +
    "global.r=[h(1),h(1.2),h(0.8)];";
  const run = await runApp({ files: [smart, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 200, action: "eval", code: "r" }] });
  const [a, b, c] = run.evals[0];
  assert.equal(a, 27, "Vector 20 x 1.364"); // round(20*240/176)
  assert.equal(b, 27, "120% clamped to the width scale: never wider than the layout");
  assert.ok(c >= 21 && c <= 22, `80% text: ${c}`);
});

// Hardware 2026-11-15: colours looked wrong with the 16-colour buffer. With memory available the buffer is 8bpp.
test("C16Smart buffer keeps colours close (8bpp when memory allows)", async () => {
  const app = "g.setColor('#ff6600').fillRect(0,0,175,175);";
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", mode: "adaptive", adaptiveSafe: true, timeoutMs: 8000, steps: [
    { at: 300, action: "eval", code: "[g.c16buffer&&g.c16buffer.getBPP(), __c16phys.getPixel(100,100), process.memory(false).free]" },
  ] });
  const [bpp, px, free] = run.evals[0];
  assert.equal(bpp, 8, `8bpp buffer chosen when memory allows (free after: ${free})`);
  const r = (px >> 11) * 255 / 31, gg = ((px >> 5) & 63) * 255 / 63, b = (px & 31) * 255 / 31; // RGB565 -> RGB
  assert.ok(Math.abs(r - 255) < 40 && Math.abs(gg - 102) < 40 && b < 40, `orange stays orange: ${[r, gg, b].map(Math.round)}`);
});

// Hardware 2026-11-15: Sonic Clock's 176-px landscape left ~35 px empty in adaptive. Stretch fills 240x280.
test("C16Smart stretch mode fills the whole panel from the 176x176 app canvas", async () => {
  const app = "g.setColor('#ff6600').fillRect(0,0,175,175);g.setColor('#00f').fillRect(80,80,95,95);";
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", mode: "stretch", timeoutMs: 8000, steps: [
    { at: 400, action: "eval", code: "[g.getWidth(),g.getHeight(),__c16phys.getPixel(0,0),__c16phys.getPixel(239,279),__c16phys.getPixel(120,140)]" },
  ] });
  assert.deepEqual(run.errors, [], run.raw.slice(-800));
  const [w, h, tl, br, mid] = run.evals[0];
  assert.deepEqual([w, h], [176, 176], "app sees a Bangle.js 2 screen");
  assert.equal(tl, br, "corners both painted: full 240x280 coverage");
  assert.notEqual(tl, mid, "virtual (88,88) lands at physical (120,140)");
  assert.equal(mid & 0xF800, 0, "centre is the blue box");
});

// Hardware 2026-11-15: Mountain Pass (mtnclock) uses RGB565 numbers (sun 0xFD20); buffers treated them as palette indices.
for (const mode of ["adaptive", "stretch", "original"]) test(`C16Smart ${mode}: numeric colours are RGB565 like Bangle.js 2`, async () => {
  const app = "g.setColor(0xFD20).fillRect(0,0,175,87);g.setColor(0x001F).fillRect(0,88,175,175);";
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", mode, adaptiveSafe: true, timeoutMs: 8000, steps: [
    { at: 400, action: "eval", code: "[__c16phys.getPixel(120,60),__c16phys.getPixel(120,250),__c16phys.getBPP()]" },
  ] });
  // The runner's original-mode surface is 4bpp (Mac palette, as jswrap_graphics.c PALETTE_4BIT): map indices to RGB565.
  const MAC = [0x0, 0x4228, 0x8c51, 0xbdd7, 0xcc40, 0x8a20, 0x320, 0x7e0, 0x7ff, 0x1f, 0x8811, 0xf81f, 0xf800, 0xfc40, 0xffe0, 0xffff];
  const [p1, p2, bpp] = run.evals[0];
  const rgb = px => [(px >> 11) * 255 / 31, ((px >> 5) & 63) * 255 / 63, (px & 31) * 255 / 31].map(Math.round);
  const [orange, blue] = [p1, p2].map(px => rgb(bpp == 4 ? MAC[px] : px));
  assert.ok(orange[0] > 200 && orange[1] > 90 && orange[1] < 200 && orange[2] < 60, `0xFD20 -> orange: ${orange}`);
  assert.ok(blue[0] < 60 && blue[1] < 60 && blue[2] > 200, `0x001F -> blue: ${blue}`);
});

// Hardware 2026-11-15: the bezel/cut corners hid text drawn at the panel edge. Apps are mapped inside a margin.
test("C16Smart screen margin: canvas inset, border black, touch uses the same geometry", async () => {
  const app = "g.setColor('#f00').fillRect(0,0,175,175);";
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", mode: "stretch", margin: 8, timeoutMs: 8000, steps: [
    { at: 400, action: "eval", code: "var P=__c16phys,T=require('C16Smart').touchMap(g.c16geom);[P.getPixel(2,2),P.getPixel(237,277),P.getPixel(8,8),P.getPixel(231,271),T.x(8),T.y(8),T.x(231),T.y(271)]" },
  ] });
  assert.deepEqual(run.errors, [], run.raw.slice(-800));
  const [b1, b2, c1, c2, tx0, ty0, tx1, ty1] = run.evals[0];
  assert.deepEqual([b1, b2], [0, 0], "margin cleared to black");
  assert.deepEqual([c1, c2], [0xF800, 0xF800], "canvas painted from (8,8) to (231,271)");
  assert.deepEqual([tx0, ty0, tx1, ty1], [0, 0, 175, 175], "touch maps the inset canvas back to 0..175");
});

// Hardware 2026-11-15: Sonic's g.setTheme({bg:"#0099ff"}) on the 8bpp buffer left a black widget bar after reset().
test("C16Smart buffers keep setTheme colours (theme stays RGB565, reset keeps the app's background)", async () => {
  const app = "g.setTheme({bg:'#0099ff',fg:'#fff'}).clear();g.reset();g.clearRect(0,0,175,30);";
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", mode: "stretch", timeoutMs: 8000, steps: [
    { at: 400, action: "eval", code: "[__c16phys.getPixel(120,10),__c16phys.getPixel(120,200),g.theme.bg]" },
  ] });
  const rgb = px => [(px >> 11) * 255 / 31, ((px >> 5) & 63) * 255 / 63, (px & 31) * 255 / 31].map(Math.round);
  const [top, mid, bg] = run.evals[0];
  for (const px of [top, mid]) { const c = rgb(px); assert.ok(c[0] < 60 && c[1] > 110 && c[1] < 190 && c[2] > 200, `#0099ff kept: ${c}`); }
  const t = rgb(bg); assert.ok(t[2] > 200 && t[0] < 60, `global theme bg is RGB565 #0099ff: ${t}`);
});
