// Evaluate one BangleApps package on the upstream host engine: Bangle.js 2
// reference render plus C16 Original/Enhanced/Adaptive, at deterministic
// capture states, with blank-frame and error classification.
import { runApp, frameTo565 } from "../simulator/engine.js";

export const MODES = ["bangle2", "original", "enhanced", "adaptive"];
// Capture states (ms after app load). Inputs are simulated (see engine.js).
export const STEPS = [
  { at: 300, action: "capture", label: "initial" },
  { at: 1500, action: "capture", label: "timers" },
  { at: 1550, action: "touch", x: 88, y: 88 },
  { at: 1850, action: "capture", label: "touch" },
  { at: 1900, action: "swipe", dx: -1, dy: 0 },
  { at: 2200, action: "capture", label: "swipe" },
  { at: 2250, action: "button" },
  { at: 2550, action: "capture", label: "button" }
];
const HEADLESS_TYPES = new Set(["bootloader", "module", "RAM", "defaultconfig", "locale", "notify", "scheduler", "settings", "textinput"]);
const WIDGET_HOST = 'g.clear();Bangle.loadWidgets();Bangle.drawWidgets();';
const CLKINFO_HOST = 'g.clear();Bangle.loadWidgets();Bangle.drawWidgets();var ci=require("clock_info").load();var m=require("clock_info").addInteractive(ci,{x:20,y:60,w:136,h:56,draw:function(itm,info,o){g.reset().clearRect(o.x,o.y,o.x+o.w-1,o.y+o.h-1);if(o.focus)g.drawRect(o.x,o.y,o.x+o.w-1,o.y+o.h-1);g.setFont("6x8:2").setFontAlign(0,0).drawString(info.text,o.x+o.w/2,o.y+o.h/2);}});';

/** Which storage file starts the app, and whether one must be synthesised. */
export function entryPoint(entry, files) {
  const type = entry.type || "app";
  const app = files.find(f => f.owner === entry.id && /\.app\.js$/.test(f.name));
  if (type === "widget") return { kind: "widget", main: "c16.widhost.app.js", host: WIDGET_HOST };
  if (type === "clkinfo") return { kind: "clkinfo", main: "c16.cihost.app.js", host: CLKINFO_HOST };
  if (app) return { kind: "app", main: app.name };
  if (HEADLESS_TYPES.has(type)) return { kind: "headless", main: "c16.headless.app.js", host: "g.clear();" };
  return { kind: "none" };
}

export const isBlank = frame => { const first = frame.buffer[0]; return frame.buffer.every(p => p === first); };

/** Pull API names out of upstream error messages. */
export function missingApis(errors) {
  const apis = new Set();
  for (const e of errors) {
    for (const re of [/Function "(\w+)" not found/, /"(\w+)" is not defined/, /Module "?([\w.]+)"? not found/, /Cannot read property '(\w+)'/]) { const m = e.match(re); if (m) apis.add(m[1]); }
  }
  return [...apis].sort();
}

/** Why a run's frames look the way they do. */
export function classifyRender(kind, frames, errors) {
  if (kind === "headless") return errors.length ? "headless-error" : "headless";
  const states = Object.fromEntries(frames.map(f => [f.label, !isBlank(f)]));
  if (states.initial) return errors.length ? "rendered-with-errors" : "rendered";
  if (states.timers) return "renders-after-timers";
  if (states.touch || states.swipe || states.button) return "renders-after-input";
  if (!frames.length) return "no-frame";
  const text = errors.join("\n");
  if (/not found|NO_FILE|Storage|undefined.*image|Invalid image/i.test(text)) return "blank-missing-asset";
  if (/font/i.test(text)) return "blank-font-error";
  if (errors.length) return "blank-error";
  return "blank";
}

export async function evaluatePackage(entry, pkg, { modes = MODES, steps = STEPS } = {}) {
  const point = entryPoint(entry, pkg.files);
  const result = { id: entry.id, name: entry.name, type: entry.type || "app", kind: point.kind, packaged: pkg.status, diagnostics: pkg.diagnostics, missingDependencies: pkg.missingDependencies, runs: {} };
  if (point.kind === "none") return { ...result, status: "not-runnable" };
  const files = point.host ? [...pkg.files, { name: point.main, content: point.host }] : pkg.files;
  for (const mode of modes) {
    const run = await runApp({ files, main: point.main, mode: mode === "bangle2" ? undefined : mode, adaptiveSafe: false, steps, timeoutMs: 15000 });
    const frames = run.frames.map(f => ({ label: f.label, ...frameTo565(f) }));
    const crashed = run.exit && run.exit.signal ? `engine-crash:${run.exit.signal}` : null;
    result.runs[mode] = { frames, errors: run.errors, harnessErrors: run.harnessErrors, loads: run.loads, timedOut: run.timedOut, crashed, memory: run.end?.mem, render: crashed || classifyRender(point.kind, frames, run.errors), missingApis: missingApis(run.errors) };
  }
  const ref = result.runs[modes[0]];
  result.status = ref.crashed || ref.timedOut || !ref.loads.length ? "failed" : ref.errors.length ? (/^rendered|^renders/.test(ref.render) ? "degraded" : "failed") : /blank/.test(ref.render) ? "degraded" : "passed";
  return result;
}
