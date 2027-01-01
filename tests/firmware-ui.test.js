// Host test of the embedded C16 JS (firmware/runtime) on the upstream engine. This checks code
// paths and exceptions only: the engine is an emulated 176x176 Bangle.js 2, not the C16 panel.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { engineAvailable, runApp } from "../src/simulator/engine.js";
import { fakeHrs } from "./hrs-fake.js";

before(() => { if (!engineAvailable()) execFileSync("bash", ["tools/build_host_espruino.sh"], { stdio: "inherit" }); });
const RT = new URL("../firmware/runtime/", import.meta.url).pathname;
const modules = ["C16Compat", "C16Launcher", "C16Battery", "C16Smart", "C16HWTest", "C16Apps", "C16GraphicsMode", "C16Widgets", "C16HRM", "C16CompiledC"]
  .map(n => ({ name: n, content: readFileSync(`${RT}${n}.js`, "utf8"), encoding: "utf8" }));
// The firmware's jsbootcode runs C16Compat.install on E 'init'; the harness has no E init hook, so a boot file does it.
const boot = { name: "c16.boot.js", content: 'require("C16Compat").install();' };
// The Linux host has no ADC and no sensor I2C; anything else is a real failure.
const HOST_ONLY = /Analog is not supported|accelRd|touchRd/;
const realErrors = run => run.errors.filter(e => !HOST_ONLY.test(e));

test("every C16 Hardware Test screen opens and runs without exceptions", async () => {
  const steps = []; let t = 200;
  for (let i = 0; i < 14; i++) {
    steps.push({ at: t, action: "eval", code: `(function(){var m=E.showMenu;var items;E.showMenu=function(x){items=x;return m(x);};require("C16HWTest").show();E.showMenu=m;var k=Object.keys(items).filter(function(k){return k;})[${i}];items[k]();return k;})()` });
    steps.push({ at: t + 250, action: "touch", x: 60, y: 120 });
    t += 600;
  }
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: "g.clear();" }], main: "t.app.js", steps, timeoutMs: 30000 });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-3000));
  assert.deepEqual(run.harnessErrors, []);
  assert.equal(run.evals.length, 14);
  assert.ok(run.evals.some(k => /Display/.test(k)) && run.evals.some(k => /Sensor/.test(k)), JSON.stringify(run.evals));
});

test("sample apps install via Storage and run under C16Smart after load()", async () => {
  const ids = ["c16digi", "c16gfx", "c16paint", "c16count", "c16level"];
  for (const id of ids) {
    const install = 'require("C16Apps").install();';
    const run = await runApp({ files: [...modules, boot, { name: "inst.app.js", content: `${install}setTimeout(function(){load("${id}.app.js");},50);` }], main: "inst.app.js",
      steps: [{ at: 600, action: "eval", code: "[global.__FILE__, (global.C16BOOT||[]).join(' '), require('Storage').list(/^c16.*\\.info$/).length]" }, { at: 700, action: "touch", x: 88, y: 88 }, { at: 800, action: "eval", code: id === "c16count" ? "require('Storage').readJSON('c16count.json',1)" : "1" }], timeoutMs: 15000 });
    assert.deepEqual(realErrors(run), [], `${id}: ${run.raw.slice(-2000)}`);
    const [file, boot0, infos] = run.evals[0];
    assert.equal(file, `${id}.app.js`); assert.equal(infos, 5);
    assert.match(boot0, /mode:enhanced/, `${id} must run through C16Smart: ${boot0}`);
    if (id === "c16count") assert.deepEqual(run.evals[1], { n: 1 }, "touch increments the persisted counter");
  }
});

// A clock run by .bootcde executes before E 'init' (jsiSemiInit), so the C16 setup wiped its widgets (hardware
// 2026-11-15). jsbootcode marks that path (__c16L false) and install re-runs the clock once via load(file).
test("a clock that ran before the C16 setup is reloaded once through load(file)", async () => {
  const b = { name: "c16.boot.js", content: 'global.__c16L=!!require("Storage").read("ran");require("C16Compat").install();' };
  const app = 'var S=require("Storage");S.write("ran",(S.read("ran")||"")+"x");';
  const run = await runApp({ files: [...modules, b, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000,
    steps: [{ at: 1500, action: "eval", code: "[require('Storage').read('ran'),(global.C16BOOT||[]).join(' ')]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.equal(run.evals[0][0], "xx", JSON.stringify(run.evals) + " ran once natively, once after the reload, no loop");
  assert.match(run.evals[0][1], /mode:/);
});

// Storage wiped 2026-11-15: clock faces had an empty widget bar. An empty Storage gets the standard BangleApps widgets.
test("standard widgets are installed into an empty Storage and draw in a Bangle-style clock", async () => {
  const clock = "Bangle.loadWidgets();g.clear();Bangle.drawWidgets();global.ids=Object.keys(WIDGETS).sort();";
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: clock }], main: "t.app.js", timeoutMs: 15000, steps: [
    { at: 400, action: "eval", code: "[require('Storage').list(/\\.wid\\.js$/).sort(),global.ids]" },
  ] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-2000));
  const [files, ids] = run.evals[0];
  assert.deepEqual(files, ["widbat.wid.js", "widbt.wid.js", "widlock.wid.js"]);
  assert.ok(ids.includes("bat") && ids.includes("bluetooth"), JSON.stringify(ids));
});

// Hardware 2026-11-15: the Messages widget came first, so "only into an empty Storage" never added battery/BT/lock.
test("standard widgets install once each beside other widgets; a removed one stays removed", async () => {
  const app = 'var S=require("Storage");S.write("widmessages.wid.js","//");var W=require("C16Widgets"),a=W.install();' +
    'S.erase("widbat.wid.js");S.erase("widbat.info");var b=W.install();global.r=[a,b,S.list(/\\.wid\\.js$/).sort()];';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 300, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [3, 0, ["widbt.wid.js", "widlock.wid.js", "widmessages.wid.js"]]);
});

// Lower to sleep (user request 2026-11-15), thresholds from the hardware accel log (viewing y~-0.67, arm down y~+0.85).
test("lower to sleep: arm-down after viewing locks the screen; arm-down without viewing does not", async () => {
  // emit() queues listeners, so each step checks the lock state in a later timeout
  const app = 'Bangle.setLocked(false);global.r=[];var A=function(y){Bangle.emit("accel",{x:0,y:y,z:-0.5});};' +
    'setTimeout(function(){for(var i=0;i<8;i++)A(0.85);},100);setTimeout(function(){r.push(Bangle.isLocked());A(-0.67);for(var i=0;i<8;i++)A(0.85);},200);' +
    'setTimeout(function(){r.push(Bangle.isLocked());},300);';
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 400, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [false, true]);
});

// gbmusic prompt ran off screen (hardware 2026-11-15): native appRect measured the panel, not the 176x176 canvas.
test("Bangle.appRect follows the app canvas under C16Smart, with widget rows", async () => {
  const app = 'global.WIDGETS={a:{area:"tl",width:20,y:0},b:{area:"bl",width:10}};global.r=[Bangle.appRect,!!Object.getOwnPropertyDescriptor(Bangle,"appRect")];';
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 300, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [{ x: 0, y: 24, w: 176, h: 128, x2: 175, y2: 151 }, true]);
});

// Power-on/load() reach the home clock through a C16 .bootcde (reset() never runs it: App Loader installs survive).
test("C16 .bootcde: load() with no file opens the setting.json clock", async () => {
  const app = 'var S=require("Storage");S.write("myclk.app.js","global.MY=1;");S.writeJSON("setting.json",{clock:"myclk.app.js"});' +
    'global.bc=S.read(".bootcde");setTimeout(function(){load();},50);';
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 900, action: "eval", code: "[global.__FILE__,global.MY,require('Storage').read('.bootcde')]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.equal(run.evals[0][0], "myclk.app.js"); assert.equal(run.evals[0][1], 1); assert.match(run.evals[0][2], /C16Launcher"\)\.home/);
});

// Menus swept top-down on every change (hardware 2026-11-15): E_showScroller_C16 (patch 0005) now renders the whole area
// off-screen and sends one native blit on the panel g, never on a scaled C16Smart surface.
const scrollerSrc = (() => {
  const p = readFileSync(new URL("../firmware/patches/0005-c16-hardware-lessons.patch", import.meta.url), "utf8");
  const hunk = p.split("diff --git a/libs/js/banglejs/E_showScroller_C16.js")[1].split("\ndiff --git")[0];
  return hunk.split("\n").filter(l => l.startsWith("+") && !l.startsWith("+++")).map(l => l.slice(1)).join("\n");
})();
test("E_showScroller_C16: banded native blits tile the area on the panel g, none on C16Smart surfaces", async () => {
  // An item filled with RGB565 0x001F (dark blue): the blitted pixel must map back to blue, not palette index 31 (cyan).
  const app = `global.bl=[];global.dp=[];global.lcd_spi_unbuf={display:function(on){dp.push(on);},blit:function(b,o){bl.push([o.bpp,o.x2-o.x1+1,o.y2-o.y1+1,o.dy,o.pal.length,o.dy==Bangle.appRect.y?o.pal[new Uint8Array(b)[(o.x2+1)*45+20]]:-1]);return true;}};` +
    `var S=${scrollerSrc};var opt={h:40,c:9,draw:function(i,r){g.setColor(0x001F).fillRect(r.x,r.y,r.x+r.w-1,r.y+r.h-1);},select:function(){}};` +
    `S(opt);global.n1=bl.length;global.di=0;var od=g.drawImage;g.drawImage=function(){di++;return od.apply(g,arguments);};g.c16geom={};S(opt);delete g.c16geom;g.drawImage=od;global.r=[n1,bl.length,bl[0],di,bl.slice(0,n1).map(function(x){return [x[3],x[2]];}),dp];`;
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 400, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [n1, n2, b, di, bands, dp] = run.evals[0];
  if (n1 > 1) assert.deepEqual(dp, [false, true], "multi-band redraw: panel blanked first, shown once complete (no sweep)");
  assert.equal(di, 0, "C16Smart surface: items drawn straight in, no 16bpp item buffer copies (Health app colours)");
  // Bands of ~17 KB, one native blit each, tiling the area top to bottom (menus swept when 67 KB did not fit)
  let y = bands[0][0]; for (const [dy, h] of bands) { assert.equal(dy, y, JSON.stringify(bands)); y += h; }
  assert.equal(y - bands[0][0], 176 - bands[0][0], "bands cover the whole area");
  assert.equal(n2, n1, "no blit on a C16Smart surface");
  assert.deepEqual(b.slice(0, 2), [8, 176]); assert.equal(b[4], 256);
  assert.ok((b[5] & 0x1f) >= 24 && (b[5] >> 5) < 8, `RGB565 dark blue stays blue: ${b[5].toString(16)}`);
});

// gbmusic auto-open (hardware 2026-11-15): Gadgetbridge sends musicinfo only on track change, and reloads wiped it.
test("gbmusic auto-opens on play after a reload, using the musicinfo C16 kept", async () => {
  const A = new URL("../references/bangleapps/apps/gbmusic/boot.js", import.meta.url);
  const files = [...modules, boot, { name: "a0android.boot.js", content: "global.GB=function(e){};" },
    { name: "gbmusic.boot.js", content: readFileSync(A, "utf8") }, { name: "gbmusic.json", content: '{"autoStart":true}' },
    { name: "gbmusic.app.js", content: "global.MUSIC=1;global.info=function(e){global.INFO=e.track;};global.state=function(){};" },
    { name: "c16music.json", content: '{"t":"musicinfo","artist":"A","track":"T","dur":100,"c":1,"n":1}' },
    { name: "clk.app.js", content: 'Bangle.setUI("clock");setTimeout(function(){GB({t:"musicstate",state:"play",position:1});},600);' }];
  const run = await runApp({ files, main: "clk.app.js", timeoutMs: 8000, steps: [{ at: 1500, action: "eval", code: "[global.__FILE__,global.MUSIC,global.INFO]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], ["gbmusic.app.js", 1, "T"], "auto-opened, and the app got the kept song");
});

// Mountain Pass's date sat under a cut corner (hardware 2026-11-15): a per-app margin insets one face only.
test("per-app screen margin overrides the global one for that app only", async () => {
  const app = 'var M=require("C16GraphicsMode");var a=[M.margin(),M.margin("mtnclock")];M.setMargin(18,"mtnclock");M.setMargin(6);' +
    'a.push(M.margin("mtnclock"),M.margin("other"),M.margin());global.r=a;';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 300, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [8, 8, 18, 6, 6]);
});

// Mountain Pass's date was hidden under the bottom-left cut corner (hardware 2026-11-15): only text moves inwards.
test("C16Smart cornerText: text in a cut corner slides inwards, artwork stays", async () => {
  const app = 'var P=Graphics.createArrayBuffer(240,280,4),S=require("C16Smart").install("stretch",P,{margin:8,corner:28,smooth:false});' + // canvas pixels: rasterised text
    'S.setColor(1,0,0).fillRect(0,160,175,175);S.setColor(1,1,1).setFontAlign(-1,1).drawString("WW",0,175);' +
    'var c=function(x,y){return S.getPixel(x,y);},bg=c(0,165),txt=[];for(var x=0;x<30;x++)if(c(x,170)!=bg)txt.push(x);' +
    'S.setFontAlign(-1,-1).drawString("WW",60,80);var mid=[];for(x=55;x<75;x++)if(S.getPixel(x,82)!=S.getPixel(0,0))mid.push(x);' +
    'global.r=[S.c16mode,bg==c(0,174),txt[0],mid[0]];';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 400, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [mode, bgKept, first, mid] = run.evals[0];
  assert.equal(mode, "stretch"); assert.ok(bgKept, "background fill not moved");
  assert.ok(first >= 8 && first <= 14, `corner text starts inwards (expected ~10): ${first}`);
  assert.equal(mid, 60, "text away from the corners is not moved");
});

// Without the Bangle.js Bootloader nothing re-applied setting.json's time zone (written by Gadgetbridge) after a load.
test("setting.json timezone is applied at every load", async () => {
  const app = 'var S=require("Storage");if(!S.read("tzdone")){S.writeJSON("setting.json",{timezone:5.5});S.write("tzdone","1");setTimeout(function(){load("t.app.js");},50);}else global.r=[new Date().getTimezoneOffset()];';
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 900, action: "eval", code: "global.r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [-330]);
});

// Gadgetbridge features (hardware 2026-11-15: no notifications/calls/HR request seen): the real BangleApps chain.
const gbApps = (() => {
  const A = new URL("../references/bangleapps/", import.meta.url), out = [];
  for (const a of ["android", "messages", "messagegui", "messageicons", "widmessages"]) {
    const m = JSON.parse(readFileSync(new URL(`apps/${a}/metadata.json`, A), "utf8"));
    for (const f of m.storage) if (f.url && !f.evaluate) out.push({ name: f.name, content: readFileSync(new URL(`apps/${a}/${f.url}`, A), "latin1"), encoding: "latin1" });
  }
  for (const mod of ["widget_utils", "buzz"]) out.push({ name: mod, content: readFileSync(new URL(`modules/${mod}.min.js`, A), "utf8") }); // uploaded by the App Loader
  return out;
})();
test("Gadgetbridge: notify opens the Messages GUI, call is stored, act turns the HRM on", async () => {
  const fake = fakeHrs() + 'require("C16HRM").install();';
  const run = await runApp({ files: [...modules, boot, ...gbApps, { name: "clk.app.js", content: fake + 'Bangle.setUI("clock");' }], main: "clk.app.js", timeoutMs: 12000, steps: [
    { at: 500, action: "eval", code: "GB({t:'act',hrm:true,stp:true,int:10});[Bangle.isHRMOn()]" },
    { at: 600, action: "eval", code: "GB({t:'notify',id:1,src:'WhatsApp',title:'Bob',body:'Hello'});1" },
    { at: 2500, action: "eval", code: "GB({t:'call',cmd:'incoming',name:'Alice',number:'123'});[global.__FILE__,(require('Storage').readJSON('messages.json',1)||[]).map(function(m){return m.id;})]" },
  ] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-2000));
  assert.deepEqual(run.evals[0], [true], "act {hrm:true} powers the HRS3603");
  assert.equal(run.evals[2][0], "messagegui.new.js", "a notification on the clock opens the message screen");
  assert.ok(run.evals[2][1].includes(1), JSON.stringify(run.evals[2]));
});

// Gadgetbridge's measuring screen spun forever with the sensor off (hardware 2026-11-15): Gadgetbridge sends act only
// when its own flag changes, and an app load on the watch wiped Android Integration's state. C16 re-applies it.
test("Gadgetbridge act (real-time HR) survives an app load while connected; act off clears it", async () => {
  const pre = { name: "a0.boot.js", content: 'NRF.getSecurityStatus=function(){return {connected:true};};' + fakeHrs() };
  const run = await runApp({ files: [...modules, pre, boot, ...gbApps, { name: "c16act.json", content: '{"t":"act","hrm":true,"stp":true,"int":10}' },
    { name: "clk.app.js", content: 'Bangle.setUI("clock");' }], main: "clk.app.js", timeoutMs: 10000, steps: [
    { at: 800, action: "eval", code: "[Bangle.isHRMOn(),C16GBLOG.length]" },
    { at: 900, action: "eval", code: "GB({t:'act',hrm:false,stp:false});1" },
    { at: 1200, action: "eval", code: "[Bangle.isHRMOn(),require('Storage').read('c16act.json')===undefined,C16GBLOG[C16GBLOG.length-1][1]]" },
  ] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [true, 0], "saved act re-applied after load (replay is not logged)");
  assert.deepEqual(run.evals[2], [false, true, "act"]);
});

// Bangle.js 2 display API port (2026-11-15): setLCDOverlay on the framebuffer-less panel, over C16Smart frames.
// (No C16 boot here: its own app canvas would leave no memory for this test's second stretch canvas.)
test("Bangle.setLCDOverlay: drawn over every frame, removal restores the app's pixels", async () => {
  const app = 'var P=Graphics.createArrayBuffer(240,280,4),SM=require("C16Smart"),S=SM.install("stretch",P,{margin:8,corner:0});' +
    'S.setColor(1,0,0).fillRect(0,0,175,175);S.flip();var red=P.getPixel(40,40);' +
    'var o=Graphics.createArrayBuffer(20,20,4);o.setColor(1,1,1).fillRect(0,0,19,19);var rm=0;' +
    'SM.setOverlay(S,P,o,20,20,{id:"t",remove:function(){rm++;}});var on=P.getPixel(40,45);' +
    'S.setColor(1,0,0).fillRect(0,0,175,175);S.flip();var kept=P.getPixel(40,45);' +
    'SM.setOverlay(S,P,undefined,{id:"other"});var stay=P.getPixel(40,45);SM.setOverlay(S,P,undefined,{id:"t"});' +
    'global.r=[S.c16mode,on!=red,kept==on,stay==on,P.getPixel(40,45)==red,rm];';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], ["stretch", true, true, true, true, 1]);
});
test("Bangle.setLCDOverlay and Bangle.factoryReset exist for apps (official Settings uses factoryReset)", async () => {
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: "global.r=[typeof Bangle.setLCDOverlay,typeof Bangle.factoryReset];" }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 300, action: "eval", code: "r" }] });
  assert.deepEqual(run.evals[0], ["function", "function"]);
});

// Missing Rock sensors are placeholders (user 2026-11-15): apps calling them must not crash.
test("GPS, compass and barometer placeholders answer like a Bangle.js 2 without data", async () => {
  const app = 'Bangle.getPressure().then(function(p){global.p=p;});global.r=[Bangle.setGPSPower(1,"t"),Bangle.isGPSOn(),Bangle.getGPSFix().fix,Bangle.setCompassPower(1,"t"),isNaN(Bangle.getCompass().heading),Bangle.setGPSPower(0,"t")];';
  // The host engine is a full Bangle.js 2 with these sensors: hide its natives first, as on the Rock.
  const hide = { name: "a0.boot.js", content: '["setGPSPower","setCompassPower","setBarometerPower"].forEach(function(n){Bangle[n]=undefined;});' };
  const run = await runApp({ files: [...modules, hide, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 400, action: "eval", code: "[r,p.pressure]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [[true, true, 0, true, true, false], 1013.25]);
});

// Apps screen was slow (user 2026-11-15): the list is cached until a .info file changes.
test("launcher app list is cached by the .info hash and rebuilt after an install", async () => {
  const app = 'var S=require("Storage"),L=require("C16Launcher");S.write("aa.app.js","1");S.writeJSON("aa.info",{id:"aa",name:"AA",src:"aa.app.js"});' +
    'var n1=L.apps().length;S.write("aa.app.js","wOS");var n2=L.apps().length;' + // source changed, .info not: cached list
    'S.write("bb.app.js","1");S.writeJSON("bb.info",{id:"bb",name:"BB",src:"bb.app.js"});var n3=L.apps().map(function(a){return a.id;}).sort();' +
    'global.r=[n1,n2,n3,!!S.readJSON("c16apps.json",1)];';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 400, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [n1, n2, ids, cached] = run.evals[0];
  assert.equal(n2, n1, "same list without re-reading sources"); assert.deepEqual(ids, ["bb"].concat(ids.filter(i => i != "bb")).sort()); assert.ok(!ids.includes("aa"), "rebuilt: the wOS app is now filtered"); assert.ok(cached);
});

// Gadgetbridge screenshot was black (hardware 2026-11-15): Espruino's 8bpp BMP has no colour table. C16 canvases dump a
// standard BMP with their palette.
test("g.dump() on a C16Smart canvas is a valid BMP with the real colours", async () => {
  const app = 'var P=Graphics.createArrayBuffer(240,280,4),S=require("C16Smart").install("stretch",P,{margin:8,corner:0});' +
    'S.setColor(1,0,0).fillRect(0,0,175,175);S.setColor(0,0,1).fillRect(0,0,9,9);S.flip();setTimeout(function(){S.dump();},50);';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 600, action: "eval", code: "1" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const line = run.raw.split(/\r?\n/).find(l => l.includes("data:image/bmp;base64,"));
  assert.ok(line, "a data:image/bmp line was printed");
  const b = Buffer.from(line.slice(line.indexOf(",") + 1).trim(), "base64");
  assert.equal(b.toString("latin1", 0, 2), "BM"); assert.equal(b.readUInt32LE(14), 40, "BITMAPINFOHEADER");
  assert.equal(b.readInt32LE(18), 176); assert.equal(b.readInt32LE(22), 176); assert.equal(b.readUInt16LE(28), 8);
  assert.equal(b.length, b.readUInt32LE(2), "file size field matches");
  const off = b.readUInt32LE(10), px = (x, y) => { const i = b[off + (175 - y) * 176 + x]; return [b[54 + i * 4 + 2], b[54 + i * 4 + 1], b[54 + i * 4]]; };
  assert.deepEqual(px(100, 100).map(v => v > 200 ? 1 : v < 50 ? 0 : -1), [1, 0, 0], "red body");
  assert.deepEqual(px(2, 2).map(v => v > 200 ? 1 : v < 50 ? 0 : -1), [0, 0, 1], "blue top-left corner (rows bottom-up)");
});

// Menu-tap buzz made the user turn vibration off, silencing every alert (hardware 2026-11-15): separate settings.
test("touch feedback is separate from alert vibration and off by default", async () => {
  // Each haptic call resolves {played}: the host engine does not model pin levels
  const app = 'global.r=[];Bangle.haptic("touch").then(function(x){r[0]=x.played;});Bangle.buzz(30).then(function(x){r[1]=x.played;});' +
    'setTimeout(function(){Bangle.haptics.setTouch(true);Bangle.haptic("touch").then(function(x){r[2]=x.played;r[3]=require("Storage").readJSON("setting.json",1).touchBuzz;});},100);';
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 600, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [tap, alert, after, saved] = run.evals[0];
  assert.equal(tap, false, "no buzz on menu taps by default");
  assert.equal(alert, true, "alerts still vibrate"); assert.equal(after, true, "tap buzz once enabled"); assert.equal(saved, true);
});

// New messages opened on a dark screen (hardware 2026-11-16): Bangle.js 2's memory LCD is always visible, the Rock's is not.
test("a new message or call switches the display on (not music, not in quiet mode)", async () => {
  const app = 'global.on=[];Bangle.setLCDPower=function(v){on.push(v);};' +
    'Bangle.emit("message","text",{id:1,new:1});Bangle.emit("message","music",{id:"music",new:1});Bangle.emit("message","text",{id:2});' +
    'setTimeout(function(){global.a=on.length;require("Storage").writeJSON("setting.json",{quiet:1});Bangle.emit("message","call",{id:"call",new:1});' +
    'setTimeout(function(){global.r=[a,on.length];},300);},300);'; // events are delivered after short timers
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 1200, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [1, 1]);
});

// Battery reached Gadgetbridge only minutes after connecting (hardware 2026-11-16): resent on its first message.
test("battery status is resent on the first Gadgetbridge message after a connect", async () => {
  const run = await runApp({ files: [...modules, boot, ...gbApps, { name: "clk.app.js", content: 'Bangle.setUI("clock");' }], main: "clk.app.js", timeoutMs: 8000, steps: [
    { at: 500, action: "eval", code: "global.sent=[];require('android').gbSend=function(m){sent.push(m.t);};NRF.emit('connect');1" },
    { at: 700, action: "eval", code: "GB({t:'is_gps_active'});GB({t:'is_gps_active'});1" },
    { at: 1400, action: "eval", code: "[sent.filter(function(t){return t=='status';}).length]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[2], [1], "exactly one status resend");
});

// Gadgetbridge heart-rate measurement end to end (hardware 2026-11-16: "measuring" with no readings): act → sensor →
// HRM events → Android Integration's 10 s real-time report {t:"act",hrm,rt:1} back to Gadgetbridge.
test("Gadgetbridge real-time heart rate: Android Integration reports a bpm back within ~10 s", async () => {
  const pre = { name: "a0.boot.js", content: fakeHrs() + 'require("C16HRM").install();' };
  const run = await runApp({ files: [...modules, pre, boot, ...gbApps, { name: "clk.app.js", content: 'Bangle.setUI("clock");' }], main: "clk.app.js", timeoutMs: 20000, steps: [
    { at: 500, action: "eval", code: "global.sent=[];var A=require('android'),g0=A.gbSend;A.gbSend=function(m){if(m.t=='act')sent.push([m.hrm,m.rt]);};GB({t:'act',hrm:true,stp:true,int:10});[Bangle.isHRMOn()]" },
    { at: 11500, action: "eval", code: "sent" },
    { at: 11600, action: "eval", code: "(require('Storage').readJSON('c16hrlog.json',1)||[]).map(function(x){return x[1];})" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [true]);
  const got = run.evals[1];
  assert.ok(got.length >= 1 && Math.abs(got[0][0] - 75) <= 3 && got[0][1] == 1, JSON.stringify(got));
  const kinds = run.evals[2];
  assert.equal(kinds[0], "act"); assert.ok(kinds.includes("HRM"), "readings logged in c16hrlog.json: " + JSON.stringify(kinds));
});

// E.compiledC apps (2026-11-16): the App Loader uploads console.log("[ COMPILER MESSAGE ] ...") when espruino.com
// refuses the board. C16 answers it with blocks compiled by tools/compile_c_apps.mjs (host: E.nativeCall stubbed, the
// host cannot run ARM code; on the watch it runs the binaries).
test("compiledC refusal is answered with the precompiled functions; Synthwave gets an lcdBufferPtr", async () => {
  const stub = { name: "a0.boot.js", content: 'E.nativeCall=function(o,s,b){return "nc:"+o+":"+s+":"+b.length;};' };
  const msg = 'console.log("[ COMPILER MESSAGE ] : Only official Espruino boards are supported by the Compiler Service")';
  const sw = `var gfx = ${msg};global.r=[gfx&&gfx.init,typeof gfx.tick,Bangle.getOptions().lcdBufferPtr!=0,console.log("plain"),typeof ${msg}];`;
  const run = await runApp({ files: [...modules, stub, boot, { name: "synthwave.app.js", content: sw }], main: "synthwave.app.js", timeoutMs: 8000, steps: [{ at: 600, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [init, tick, ptr, plain, second] = run.evals[0];
  assert.match(init, /^nc:125:void\(int,int,int\):\d+$/, "init at its offset with its signature");
  assert.equal(tick, "function", "frame function wrapped to copy the emulated LCD buffer"); assert.equal(ptr, true, "lcdBufferPtr set (host addresses may be negative as int32, so != 0)");
  assert.equal(plain, null, "ordinary console.log untouched (undefined, JSON null)"); assert.equal(second, "undefined", "only as many blocks as the file has");
  const other = await runApp({ files: [...modules, stub, boot, { name: "other.app.js", content: `global.r=[typeof ${msg}];` }], main: "other.app.js", timeoutMs: 8000, steps: [{ at: 600, action: "eval", code: "r" }] });
  assert.deepEqual(other.evals[0], ["undefined"], "unknown apps get nothing");
});

// Sharp text everywhere (user 2026-11-16): on stretch canvases text is drawn at panel resolution, not as enlarged pixels.
test("stretch canvas: Vector text drawn sharp on the panel, solid background kept, overdraw removes it", async () => {
  const app = 'var P=Graphics.createArrayBuffer(240,280,4),S=require("C16Smart").install("stretch",P,{margin:8,corner:0});' +
    'S.setColor(1,0,0).fillRect(0,0,175,175);S.setColor(1,1,1).setBgColor(0,0,1).setFont("Vector",20).setFontAlign(-1,-1).drawString("88",10,10,true);S.flip();' +
    'var canvasText=0,x,y;for(x=10;x<30;x++)for(y=10;y<28;y++)if(S.getPixel(x,y)==S.toColor(1,1,1))canvasText++;' +
    'var bgKept=S.getPixel(12,12)==S.toColor(0,0,1);var panelText=0;for(x=20;x<50;x++)for(y=20;y<50;y++)if(P.getPixel(x,y)==P.toColor(1,1,1))panelText++;' +
    'S.setColor(1,0,0).fillRect(0,0,175,175);S.flip();var after=0;for(x=20;x<50;x++)for(y=20;y<50;y++)if(P.getPixel(x,y)==P.toColor(1,1,1))after++;' +
    'global.r=[canvasText,bgKept,panelText>20,after];';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [0, true, true, 0], "not rasterised; solid bg kept; drawn on the panel; painted over -> gone");
});

// Scrolling titles flickered and wide text left slivers at the screen edges (hardware 2026-11-16): sharp text was
// drawn on the panel after its background and unclipped. Now it is composited into the same native blit, clipped.
test("stretch canvas: sharp text sent with its background in one blit, clipped to the app clip rect", async () => {
  const app = 'global.bl=[];global.lcd_spi_unbuf={blit:function(b,o){var n=0,lo=999,hi=-1,i,x;if(o.ovl){var u=new Uint8Array(o.ovl);' +
    'for(i=0;i<o.ovlW*o.ovlH;i++)if(u[i]!=255){n++;x=o.ovlX+i%o.ovlW;if(x<lo)lo=x;if(x>hi)hi=x;}}bl.push([!!o.ovlDst,n,lo,hi]);return true;}};' +
    'var P=Graphics.createCallback(240,280,16,function(){}),S=require("C16Smart").install("stretch",P,{margin:8,corner:0});' +
    'S.setClipRect(20,40,150,90);S.setColor(1,1,1).setFont("Vector",30).setFontAlign(-1,-1).drawString("Revenge The Revenge",-60,50);' +
    'setTimeout(function(){var n=0,lo=999,hi=-1;bl.forEach(function(e){n+=e[1];lo=Math.min(lo,e[2]);hi=Math.max(hi,e[3]);});' +
    'global.r=[bl.filter(function(e){return e[0];}).length==1&&bl.length<=3,n>50,lo>=8+Math.floor(20*224/176),hi<=8+Math.floor(151*224/176)-1];},50);';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [true, true, true, true], "one text band (+ plain rows), no strips; text present; inside the clip rect");
});

// gbmusic title swept and lost its top half (hardware 2026-11-16): with no flat band left the JS row copy ran. Without
// a band the copy stays native (background, then text).
test("stretch canvas: no memory for a text band falls back to the native copy, never the JS row sweep", async () => {
  const app = 'global.bl=0;global.lcd_spi_unbuf={blit:function(b,o){bl++;return true;}};E.getAddressOf=function(){return 0;};' +
    'var P=Graphics.createCallback(240,280,16,function(){}),di=0,pd=P.drawImage;P.drawImage=function(){di++;return pd.apply(P,arguments);};' +
    'var S=require("C16Smart").install("stretch",P,{margin:8,corner:0});' +
    'S.setColor(1,1,1).setFont("Vector",30).drawString("Blood In Your Eyes",10,50);setTimeout(function(){global.r=[bl>0,di];},50);';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [true, 0]);
});

// Synthwave clock flickered every frame (hardware 2026-11-16): the scene and the canvas were sent separately. Now one
// composite blit per frame, as Bangle.js 2's single shared buffer.
test("memory-LCD apps: one composite blit per frame, canvas transparent except the app's own drawing", async () => {
  const app = 'global.bl=[];global.lcd_spi_unbuf={blit:function(b,o){bl.push([o.bpp,!!o.ovl,o.ovlT,o.ovlDst]);return true;}};' +
    'var P=Graphics.createArrayBuffer(240,280,4),SM=require("C16Smart"),S=SM.install("stretch",P,{margin:8,corner:0,smooth:false});global.g=S;' +
    'var o=SM.lcdWrap("synthwave.app.js",{tick:function(){},init:function(){}});' +
    'setTimeout(function(){bl.splice(0);o.tick(0);var under=new Uint8Array(S.buffer)[100*176+100];' +
    'S.setColor(1,1,1).setFont("6x8",2).drawString("12",10,10,true);global.mid=[under];' +
    'setTimeout(function(){global.r=[mid[0],bl.length,bl[0],new Uint8Array(S.buffer)[100*176+100]];bl.splice(0);S.flip();global.r2=bl.length;},100);},100);';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 800, action: "eval", code: "[r,r2]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [[under, n, first, after], idle] = run.evals[0];
  assert.equal(under, 255, "canvas cleared to the transparent index before the C frame");
  assert.equal(n, 1, "exactly one blit for the frame"); assert.deepEqual(first, [3, true, 255, false], "scene + canvas overlay");
  assert.equal(after, 255, "untouched canvas stays transparent"); assert.equal(idle, 0, "no blit when nothing changed");
});

// Warp Drive (hardware 2026-11-16): "[LOADING]" stayed and the 6x8 clock flickered: recorded sharp text survived the
// per-frame clear and was redrawn over every composite. During a memory-LCD scene text goes into the canvas.
test("memory-LCD apps: built-in-font text is drawn into the canvas, startup text is gone after the first frame", async () => {
  const app = 'global.bl=[];global.lcd_spi_unbuf={blit:function(b,o){bl.push(1);return true;}};' +
    'var P=Graphics.createArrayBuffer(240,280,4),SM=require("C16Smart"),S=SM.install("stretch",P,{margin:8,corner:0});global.g=S;' +
    'S.setColor(1,1,1).setFont("6x8",2).setFontAlign(0,0).drawString("[LOADING]",88,88,true);var before=new Uint8Array(S.buffer)[88*176+60];' +
    'var o=SM.lcdWrap("warpdrive.app.js",{render:function(){},clear:function(){}});' +
    'setTimeout(function(){o.render(0);S.setColor(1,1,1).setFont("6x8",2).drawString("12:34",88,160,true);' +
    'var b=new Uint8Array(S.buffer),clk=0,x;for(x=60;x<116;x++)if(b[160*176+x]!=255)clk++;global.r=[b[88*176+60],clk>10];},100);';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 600, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [255, true], "loading text cleared with the frame; clock rasterised into the canvas");
});

// Watch faces keep their original pixel fonts (user 2026-11-16); Vector stays sharp; apps get smooth text.
test("stretch canvas without smooth text: pixel fonts rasterised as designed, Vector still sharp", async () => {
  const app = 'var P=Graphics.createArrayBuffer(240,280,4),S=require("C16Smart").install("stretch",P,{margin:8,corner:0,smooth:false});' +
    'S.setColor(1,1,1).setFont("6x8",2).setFontAlign(-1,-1).drawString("88",10,10);S.setFont("Vector",20).drawString("88",10,60);S.flip();' +
    'var px=0,vx=0,x,y,w=S.toColor(1,1,1);for(x=10;x<40;x++)for(y=10;y<26;y++)if(S.getPixel(x,y)==w)px++;for(x=10;x<40;x++)for(y=60;y<80;y++)if(S.getPixel(x,y)==w)vx++;global.r=[px>10,vx];';
  const run = await runApp({ files: [...modules, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 400, action: "eval", code: "r" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [true, 0], "6x8 kept as pixels in the canvas; Vector recorded for sharp drawing");
});

// Health app continuous HRM never started (hardware 2026-11-15): its .boot0 request went to a placeholder because
// C16HRM was installed only at E 'init'. jsbootcode now installs it first (here: a0.boot.js), then .boot0 (health),
// then the C16 setup (z.boot.js, standing in for E 'init').
test("Health app 'always on' heart rate from .boot0 keeps the sensor on after the C16 setup", async () => {
  const H = new URL("../references/bangleapps/apps/health/boot.js", import.meta.url);
  const files = [...modules,
    { name: "a0.boot.js", content: fakeHrs() + 'require("C16HRM").install();' },
    { name: "health.boot.js", content: readFileSync(H, "utf8") }, { name: "health.json", content: '{"hrm":3}' },
    { name: "z.boot.js", content: 'require("C16Compat").install();' }, { name: "t.app.js", content: "1" }];
  const run = await runApp({ files, main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "[Bangle.isHRMOn()]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [true]);
});
test("default clock: home() opens setting.json clock, falls back to the built-in clock", async () => {
  const app = 'var S=require("Storage");S.write("myclk.app.js","global.MY=1;");S.writeJSON("setting.json",{clock:"myclk.app.js"});' +
    'setTimeout(function(){require("C16Launcher").home();},50);';
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 600, action: "eval", code: "[global.__FILE__,global.MY]" }] });
  assert.deepEqual(run.evals[0], ["myclk.app.js", 1]);
  const app2 = 'require("Storage").writeJSON("setting.json",{clock:"gone.app.js"});setTimeout(function(){require("C16Launcher").home();},50);';
  const run2 = await runApp({ files: [...modules, boot, { name: "t.app.js", content: app2 }], main: "t.app.js", timeoutMs: 8000, steps: [{ at: 600, action: "eval", code: "[global.__FILE__]" }] });
  assert.deepEqual(realErrors(run2), [], run2.raw.slice(-1000));
  assert.deepEqual(run2.evals[0], ["t.app.js"], "missing clock file: built-in clock, no load()");
});
test("Settings: every new entry and submenu opens without exceptions", async () => {
  const open = k => `(function(){var m=E.showMenu,items;E.showMenu=function(x){items=x;return m(x);};require("C16Launcher").show();items["Settings"]();var it=items["${k}"];E.showMenu=m;if(typeof it=="function")it();return typeof it;})()`;
  const keys = ["Clock", "Wake on", "Set time", "Utilities", "Per-app mode"];
  const steps = keys.map((k, i) => ({ at: 300 + i * 300, action: "eval", code: open(k) }));
  const run = await runApp({ files: [...modules, boot, { name: "t.app.js", content: "g.clear();" }], main: "t.app.js", timeoutMs: 10000, steps });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-2000));
  assert.deepEqual(run.evals, keys.map(() => "function"));
});

// Hardware 2026-11-15: resets every 5 s while disconnected with no readable cause. Patch 0007 keeps the NRF ERROR in
// no-init RAM; C16Compat logs it at the next boot.
test("last NRF error before a reset is logged to c16err.json and cleared", async () => {
  const stub = 'global.cleared=0;Bangle.c16LastError=function(c){if(cleared)return;if(c)cleared=1;return {code:0x3004,line:123,file:"bluetooth.c"};};';
  const run = await runApp({ files: [...modules, { name: "a.stub.boot.js", content: stub }, boot, { name: "t.app.js", content: "g.clear();" }], main: "t.app.js", timeoutMs: 8000, steps: [
    { at: 400, action: "eval", code: "[require('Storage').readJSON('c16err.json',1),cleared]" },
  ] });
  const [log, cleared] = run.evals[0];
  assert.equal(cleared, 1, "record cleared after logging");
  assert.equal(log.length, 1); assert.equal(log[0].code, 0x3004); assert.equal(log[0].file, "bluetooth.c");
  assert.match(run.raw, /reset after NRF ERROR 0x3004 at bluetooth\.c:123/);
});
// Pixel battery widget (user 2026-11-16): phones read the BLE Battery Service from bonded watches. Installed before
// .boot0, kept through later setServices calls (HID setting, apps), set only when not already declared.
test("BLE Battery Service: declared once, kept through later setServices, updated by value", async () => {
  const files = [...modules,
    { name: "a0.boot.js", content: 'global.ss=[];global.us=0;global.has=0;NRF.setServices=function(d,o){ss.push([Object.keys(d),o]);has=1;};' +
      'NRF.updateServices=function(d){if(!has)throw new Error("no service");us++;};global.__c16bas=require("C16Compat").bas();' },
    { name: "b.boot.js", content: 'NRF.setServices({},{uart:true,hid:[1]});' },
    { name: "z.boot.js", content: 'require("C16Compat").install();' }, { name: "t.app.js", content: "1" }];
  const run = await runApp({ files, main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "[ss,us]" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  const [ss, us] = run.evals[0];
  assert.equal(ss.length, 1, "no second setServices: the HID call already carried it");
  assert.deepEqual(ss[0], [[String(0x180F)], { uart: true, hid: [1] }], "battery service merged, options kept");
  assert.ok(us >= 1, "value pushed by updateServices");
});
// Every load's .boot0 setServices({},{uart:true}) restarted the SoftDevice (links dropped for minutes, 2026-11-16).
test("BLE Battery Service: repeated identical setServices from .boot0 is skipped once applied", async () => {
  const files = [...modules,
    { name: "a0.boot.js", content: 'global.n=0;global.has=0;NRF.setServices=function(d,o){n++;has=1;};' +
      'NRF.updateServices=function(){if(!has)throw new Error("no service");};global.__c16bas=require("C16Compat").bas();' },
    { name: "b.boot.js", content: 'NRF.setServices({},{uart:true});NRF.setServices({},{uart:true});NRF.setServices({0x1234:{}},{uart:true});' },
    { name: "t.app.js", content: "1" }];
  const run = await runApp({ files, main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "n" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.equal(run.evals[0], 2, "first applied, identical repeat skipped, app service applied");
});
test("BLE Battery Service: media-control HID added so Android counts the watch as connected", async () => {
  const files = [...modules,
    { name: "a0.boot.js", content: 'global.ss=[];NRF.setServices=function(d,o){ss.push([Object.keys(d),o.uart,o.hid&&o.hid.length]);};' +
      'NRF.updateServices=function(){throw new Error("no service");};global.__c16bas=require("C16Compat").bas();' },
    { name: "z.boot.js", content: 'require("C16Compat").install();' }, { name: "t.app.js", content: "1" }];
  const run = await runApp({ files, main: "t.app.js", timeoutMs: 8000, steps: [{ at: 500, action: "eval", code: "ss" }] });
  assert.deepEqual(realErrors(run), [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [[[String(0x180F)], true, 39]]);
});
// The Rock Updater app types these lines into the Bluetooth console (its Watch.kt: ESPRUINO_ASK, ESPRUINO_RESTART).
test("Rock Updater: version and battery answer, dfu() restarts into DfuTarg", async () => {
  const boot = readFileSync(new URL("../firmware/board/C16.py", import.meta.url), "utf8").match(/global\.dfu=function\(\)\{.*?\};/)[0];
  const files = [...modules, { name: "C16Build", content: 'exports.build="rock9";exports.commit="1234abcd5678";' }, { name: "t.app.js", content: "1" }];
  const run = await runApp({ files, main: "t.app.js", timeoutMs: 8000, steps: [
    { at: 400, action: "eval", code: 'JSON.stringify({v:process.version,b:(b=>b.build||b.commit.substr(0,8))(require("C16Build")),p:E.getBattery()})' },
    { at: 500, action: "eval", code: `(function(){var l=[],poke32=function(a,v){l.push(a,v);},E={reboot:function(){l.push("reboot");}},global={};${boot}global.dfu();return l;})()` },
  ] });
  assert.match(run.evals[0], /^\{"v":"2v\d+[^"]*","b":"1234abcd","p":\d+\}$/);
  assert.deepEqual(run.evals[1], [0x4000051c, 1, "reboot"]);
});
