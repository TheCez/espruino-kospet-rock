// The real Bangle.js 2 system apps on the C16 runtime (user request 2026-11-15: "go through the real Bangle.js 2
// operating system"): official Settings, Launcher, About and the Bootloader's bootupdate.js from the pinned BangleApps,
// with the modules the App Loader uploads, under the C16 boot (C16Compat + C16Smart). Host engine, not hardware.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { engineAvailable, runApp } from "../src/simulator/engine.js";

before(() => { if (!engineAvailable()) execFileSync("bash", ["tools/build_host_espruino.sh"], { stdio: "inherit" }); });
const RT = new URL("../firmware/runtime/", import.meta.url), A = new URL("../references/bangleapps/", import.meta.url);
const modules = ["C16Compat", "C16Launcher", "C16Battery", "C16Smart", "C16HWTest", "C16Apps", "C16GraphicsMode", "C16Widgets", "C16HRM"]
  .map(n => ({ name: n, content: readFileSync(new URL(`${n}.js`, RT), "utf8") }));
const app = (a, pick) => JSON.parse(readFileSync(new URL(`apps/${a}/metadata.json`, A), "utf8")).storage
  .filter(s => s.url && !s.evaluate && (!pick || pick(s)))
  .map(s => ({ name: s.name, content: readFileSync(new URL(`apps/${a}/${s.url}`, A), "latin1"), encoding: "latin1" }));
const mod = (n, f) => ({ name: n, content: readFileSync(new URL(`modules/${f}`, A), "utf8") }); // App Loader uploads these
const files = [...modules, { name: "c16.boot.js", content: 'require("C16Compat").install();' },
  ...app("setting"), ...app("launch"), ...app("about", s => s.url == "app-bangle2.js"), ...app("boot", s => s.name == "bootupdate.js"),
  ...["widbat", "widbt", "widlock"].flatMap(w => app(w)), mod("launch_utils", "launch_utils.js"), mod("widget_utils", "widget_utils.min.js"),
  { name: "setting.info", content: '{"id":"setting","name":"Settings","src":"setting.app.js","type":"app"}' },
  { name: "about.info", content: '{"id":"about","name":"About","src":"about.app.js"}' }];

test("official Settings opens and navigates three menu levels without errors", async () => {
  const run = await runApp({ files, main: "setting.app.js", timeoutMs: 15000, steps: [
    { at: 600, action: "touch", x: 88, y: 95 }, { at: 1100, action: "touch", x: 88, y: 95 }, { at: 1600, action: "touch", x: 88, y: 95 },
    { at: 2200, action: "eval", code: "[global.__FILE__]" }] });
  assert.deepEqual(run.errors, [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], ["setting.app.js"]);
});
test("official Launcher lists apps and launches one with a tap", async () => {
  const run = await runApp({ files, main: "launch.app.js", timeoutMs: 15000, steps: [{ at: 600, action: "touch", x: 88, y: 60 }, { at: 1500, action: "eval", code: "[global.__FILE__]" }] });
  assert.deepEqual(run.errors, [], run.raw.slice(-1500));
  assert.notEqual(run.evals[0][0], "launch.app.js", "a tap launched an app");
});
test("official About app runs", async () => {
  const run = await runApp({ files, main: "about.app.js", timeoutMs: 10000, steps: [{ at: 1200, action: "eval", code: "[global.__FILE__]" }] });
  assert.deepEqual(run.errors, [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], ["about.app.js"]);
});
test("official Bootloader's bootupdate.js builds .boot0 and .widcache", async () => {
  // .boot0 is the engine's own harness, so bootupdate's .boot0 goes to .boot0x and its final eval(.boot0) is cut.
  const bu = 'var S=require("Storage"),w=S.write,rd=S.read;S.write=function(n){if(n==".boot0")n=".boot0x";return w.apply(S,[n].concat([].slice.call(arguments,1)));};' +
    'setTimeout(function(){var c=rd.call(S,"bootupdate.js");try{eval(c.slice(0,c.lastIndexOf("eval(require")));}catch(e){global.BUE=String(e);}},100);';
  const run = await runApp({ files: [...files, { name: "bu.app.js", content: bu }], main: "bu.app.js", timeoutMs: 10000,
    steps: [{ at: 2500, action: "eval", code: "var S=require('Storage');[global.BUE,(S.read('.boot0x')||'').indexOf('E.setTimeZone')>=0,(S.read('.widcache')||'').indexOf('WIDGETS')>=0]" }] });
  assert.deepEqual(run.errors, [], run.raw.slice(-1500));
  assert.deepEqual(run.evals[0], [null, true, true]);
});
