// Runs Bangle.js apps inside the pinned upstream Espruino interpreter built for
// the host (tools/build_host_espruino.sh). Graphics, fonts, images, offscreen
// buffers, E.showMenu/setUI/widgets are upstream code, not reimplementations.
// Inputs (touch/swipe/button) are simulated: they are emitted as Bangle events
// or delivered to setWatch callbacks, because Linux has no touch/GPIO hardware.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeEspruinoImage } from "./raster.js";

export const ENGINE = join(dirname(fileURLToPath(import.meta.url)), "../../out/host-espruino/espruino");
export const engineAvailable = () => existsSync(ENGINE);
const SMART = join(dirname(fileURLToPath(import.meta.url)), "../../firmware/runtime/C16Smart.js");

/** Bangle.js 2 LCD: 3bpp, bit2=R bit1=G bit0=B (measured on the engine). */
export const BANGLE2_PALETTE = Object.freeze([0x0000, 0x001f, 0x07e0, 0x07ff, 0xf800, 0xf81f, 0xffe0, 0xffff]);

/** JS string literal safe for Espruino: ASCII only, binary chars as \xNN. */
export function espruinoString(value) {
  let out = '"';
  for (const ch of String(value)) {
    const c = ch.codePointAt(0);
    if (c === 34 || c === 92) out += "\\" + ch;
    else if (c >= 32 && c < 127) out += ch;
    else if (c < 256) out += "\\x" + c.toString(16).padStart(2, "0");
    else if (c < 0x10000) out += "\\u" + c.toString(16).padStart(4, "0");
    else { const s = ch; out += "\\u" + s.charCodeAt(0).toString(16) + "\\u" + s.charCodeAt(1).toString(16); }
  }
  return out + '"';
}

// Harness that runs as .boot0 before every load()ed app. Kept ES5 for Espruino.
const HARNESS = `
(function(){
var S=require("Storage"),st=S.readJSON(".c16h",1);
// Deterministic: fixed wall clock (2026-01-01 10:09:30 UTC) on first boot, seeded Math.random.
if(!st){setTime(1767262170);st={t0:getTime(),loads:0};}st.loads++;S.writeJSON(".c16h",st);
var seed=12345+st.loads;Math.random=function(){seed=(seed*16807)%2147483647;return (seed-1)/2147483646;};
var steps=S.readJSON(".c16steps",1)||[],el=(getTime()-st.t0)*1000;
function out(t,d){print("@@C16 "+t+" "+d);}
setTimeout(function(){E.setConsole("USB",{force:true});out("LOAD",JSON.stringify({file:global.__FILE__,n:st.loads}));},0);
// Host gap: Linux upstream has no BLE stack. Deterministic simulated provider, only where missing.
if(typeof NRF==="undefined")global.NRF={__c16simulated:true,getSecurityStatus:function(){return {connected:false,advertising:true,simulated:true};},getAddress:function(){return "c1:60:00:00:00:01 public";},
 setAdvertising:function(){},setServices:function(){},updateServices:function(){},setScan:function(){},findDevices:function(cb){if(cb)setTimeout(cb,10,[]);},requestDevice:function(){return Promise.reject(new Error("BLE simulated: no devices"));},
 getAdvertisingData:function(){return [];},setTxPower:function(){},disconnect:function(){},sleep:function(){},wake:function(){},getBattery:function(){return 3.0;},restart:function(){},setConnectionInterval:function(){},setLowPowerConnection:function(){}};
if(typeof Bluetooth==="undefined")global.Bluetooth={__c16simulated:true,write:function(){},print:function(){},println:function(){},setConsole:function(){},available:function(){return 0;},read:function(){return "";}};
// C16 render modes: apps get a C16Smart g; the 240x280 physical surface is captured instead.
var M=S.readJSON(".c16mode",1);
if(M&&M.mode){var P=Graphics.createArrayBuffer(240,280,M.mode=="original"?4:16,{msb:true});// native = C16 firmware g (240x280 RGB565)
P.setColor(g.theme.fg).setBgColor(g.theme.bg).clear();if(!P.flip)P.flip=function(){};global.__c16phys=P;global.g=M.mode=="native"?P:require("C16Smart").install(M.mode,P,M);}
// Memory realism: the engine has 40000 vars; reserve everything above the device budget
// (Bangle.js 2: 12000, C16 board: 7000). The host-only physical surface is excluded.
var BUDGET=12000; // Bangle.js 2 and C16 (since direct RGB565 freed the framebuffer) both have 12000 vars
// Chunked so re-reserving after a capture survives fragmentation.
function reserve(){var m=process.memory(false),n=m.free-(BUDGET-m.usage+(global.__c16phys?E.getSizeOf(__c16phys):0)),r=[];while(n>0){var k=Math.min(n,500);r.push(new Uint8Array(k*m.blocksize));n-=k+1;}global.__c16reserve=r;}
reserve();
var W=[],sw=global.setWatch,cw=global.clearWatch;
global.setWatch=function(f,p,o){var id=sw(f,p,o);W.push({id:id,f:f,p:p,o:o||{}});return id;};
global.clearWatch=function(id){if(id===undefined){W=[];return cw();}W=W.filter(function(w){return w.id!==id;});return cw(id);};
function press(pin,ms){var t=getTime();W.filter(function(w){return w.p===pin;}).forEach(function(w){
  var e=w.o.edge;if(e==="rising"||e===1||e===undefined||e==="both"||e===0)w.f({state:true,time:t,lastTime:t-1,pin:pin});
  if(e==="falling"||e===-1||e==="both"||e===0||e===undefined)w.f({state:false,time:t+ms/1000,lastTime:t,pin:pin});
  if(!w.o.repeat)W=W.filter(function(x){return x!==w;});});}
function cap(s){if(!global.__c16phys)return out("FRAME",s.label+" "+btoa(g.asImage("string")));
  if(g.flip)g.flip();var P=__c16phys,w=P.getWidth(),h=P.getHeight(),t=Graphics.createArrayBuffer(w,20,16,{msb:true}),y;
  for(y=0;y<h;y+=20){t.clear();t.drawImage(P,0,-y);out("STRIP",s.label+" "+w+" "+h+" "+y+" "+btoa(E.toString(t.buffer)));}}
// App memory = usage minus host-only reserve and physical surface.
function appMem(){var m=process.memory(false);return {usage:m.usage-(global.__c16reserve?E.getSizeOf(__c16reserve):0)-(global.__c16phys?E.getSizeOf(__c16phys):0),budget:BUDGET};}
var A={
 capture:function(s){delete global.__c16reserve;try{cap(s);}finally{reserve();}},
 touch:function(s){var p={x:s.x,y:s.y,type:0};Bangle.emit("touch",s.button||1,p);Bangle.emit("drag",{x:s.x,y:s.y,dx:0,dy:0,b:1});Bangle.emit("drag",{x:s.x,y:s.y,dx:0,dy:0,b:0});},
 swipe:function(s){Bangle.emit("swipe",s.dx|0,s.dy|0);},
 drag:function(s){var n=4,i;for(i=0;i<=n;i++)Bangle.emit("drag",{x:s.x+s.dx*i/n,y:s.y+s.dy*i/n,dx:i?s.dx/n:0,dy:i?s.dy/n:0,b:i<n?1:0});},
 button:function(s){press(BTN1,s.ms||100);},
 eval:function(s){var v=eval(s.code);delete global.__c16reserve;try{out("EVAL",JSON.stringify(v)||"null");}finally{v=undefined;reserve();}},
 end:function(){out("END",JSON.stringify({mem:appMem(),loads:st.loads}));}
};
steps.forEach(function(s){var d=s.at-el;if(d<0&&s.action!=="end")return;setTimeout(function(){try{A[s.action](s);}catch(e){out("HERROR",JSON.stringify(String(e)));}},Math.max(d,1));});
})();
// The Bangle bootloader app concatenates *.boot.js into .boot0 (global scope); .boot0 is ours, so run them here.
var __c16b=require("Storage").list(/\.boot\.js$/).sort();
for(var __c16i=0;__c16i<__c16b.length;__c16i++){try{eval(require("Storage").read(__c16b[__c16i]));}catch(e){print("@@C16 BOOTERR "+JSON.stringify(__c16b[__c16i]+": "+e));}}
delete __c16b;delete __c16i;
`;

// Two passes: a doubled prompt (">\x1b[J>\x1b[J@@C16 ...") only becomes line-leading ">>" after the escapes go.
const CLEAN_ESC = /\r|\x1b\[J/g, CLEAN_PROMPT = /^>+/gm;

/** Install script: like the App Loader, files are written one at a time (read from
 * the run directory with fs, so RAM is reclaimed between files). `evaluate`
 * files are stored as the result of evaluating them. */
export function buildScript({ files = [], main, mode }) {
  const lines = ['var S=require("Storage"),F=require("fs");'];
  files.forEach((f, i) => { if (typeof f.content === "string") lines.push(`S.write(${espruinoString(f.name)},${f.evaluate ? `eval(F.readFileSync("pkg/${i}"))` : `F.readFileSync("pkg/${i}")`});`); });
  lines.push(`S.write(".boot0",F.readFileSync("harness.js"));`, `S.write(".c16steps",F.readFileSync("steps.json"));`);
  if (mode) lines.push(`S.write(".c16mode",F.readFileSync("mode.json"));`);
  lines.push(main ? `load(${espruinoString(main)});` : "load();");
  return lines.join("\n");
}

export function parseOutput(raw) {
  const text = raw.replace(CLEAN_ESC, "").replace(CLEAN_PROMPT, "");
  const result = { frames: [], loads: [], errors: [], evals: [], end: null, harnessErrors: [] };
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^@@C16 (\w+) (.*)$/);
    if (m) {
      const [, tag, data] = m;
      if (tag === "FRAME") { const sp = data.indexOf(" "); result.frames.push({ label: data.slice(0, sp), image: Buffer.from(data.slice(sp + 1), "base64").toString("latin1") }); }
      else if (tag === "STRIP") {
        const [label, w, h, y, b64] = data.split(" "); const width = +w, height = +h, bytes = Buffer.from(b64, "base64");
        let frame = result.frames.find(f => f.label === label && f.buffer);
        if (!frame) { frame = { label, width, height, buffer: new Uint16Array(width * height) }; result.frames.push(frame); }
        for (let i = 0; i + 1 < bytes.length && +y * width + i / 2 < frame.buffer.length; i += 2) frame.buffer[+y * width + i / 2] = (bytes[i] << 8) | bytes[i + 1];
      }
      else if (tag === "LOAD") result.loads.push(JSON.parse(data));
      else if (tag === "EVAL") result.evals.push(JSON.parse(data));
      else if (tag === "END") result.end = JSON.parse(data);
      else if (tag === "HERROR") result.harnessErrors.push(JSON.parse(data));
      else if (tag === "BOOTERR") result.errors.push(`boot: ${JSON.parse(data)}`);
    } else if (/^Uncaught /.test(line) || /^ERROR: /.test(line)) {
      result.errors.push([line, lines[i + 1], lines[i + 2]].filter(Boolean).join("\n").trim());
    }
  }
  return result;
}

/** Decode a captured 176x176 3bpp Bangle.js 2 frame to RGB565 pixels. */
export function frameTo565(frame) {
  if (frame && frame.buffer) return frame; // C16 physical 240x280 RGB565 capture
  return decodeEspruinoImage(typeof frame === "string" ? frame : frame.image, 0xffff, 0, 0, BANGLE2_PALETTE);
}

function prepare(options) {
  const dir = mkdtempSync(join(tmpdir(), "c16-engine-"));
  const steps = [...(options.steps || [{ at: 500, action: "capture", label: "initial" }])];
  if (!steps.some(s => s.action === "end")) steps.push({ at: Math.max(...steps.map(s => s.at)) + 50, action: "end" });
  mkdirSync(join(dir, "pkg"));
  const files = [...(options.files || [])];
  if (options.mode) { files.push({ name: "C16Smart", content: readFileSync(SMART, "utf8"), encoding: "utf8" }); writeFileSync(join(dir, "mode.json"), JSON.stringify({ mode: options.mode, adaptiveSafe: Boolean(options.adaptiveSafe), margin: options.margin || 0 })); }
  files.forEach((f, i) => { if (typeof f.content === "string") writeFileSync(join(dir, "pkg", String(i)), Buffer.from(f.content, f.encoding === "utf8" ? "utf8" : "latin1")); });
  writeFileSync(join(dir, "harness.js"), HARNESS); writeFileSync(join(dir, "steps.json"), JSON.stringify(steps));
  writeFileSync(join(dir, "run.js"), buildScript({ ...options, files, mode: Boolean(options.mode) }));
  return dir;
}
const finish = (dir, raw, timedOut) => { if (process.env.C16_ENGINE_KEEP) console.error(`engine run kept: ${dir}`); else rmSync(dir, { recursive: true, force: true }); return { ...parseOutput(raw), timedOut, raw }; };


/** Run in a fresh engine process (own cwd => own fake flash). The harness
 * cannot call quit() after load() (that native is not re-registered), so the
 * process is stopped once it prints the END marker. */
export function runApp(options) {
  const dir = prepare(options);
  return new Promise(resolve => {
    // stdin stays an open pipe: on EOF the REPL busy-loops (seen as high sys time).
    const child = spawn(ENGINE, ["run.js"], { cwd: dir, stdio: ["pipe", "pipe", "pipe"] });
    let raw = "", timedOut = false, done = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, options.timeoutMs || 10000);
    child.stdout.setEncoding("latin1");
    child.stdout.on("data", chunk => { raw += chunk; if (!done && raw.includes("@@C16 END ")) { done = true; setTimeout(() => child.kill("SIGKILL"), 20); } });
    child.on("close", (code, signal) => { clearTimeout(timer); resolve({ ...finish(dir, raw, timedOut && !done), exit: done ? null : { code, signal } }); });
  });
}
