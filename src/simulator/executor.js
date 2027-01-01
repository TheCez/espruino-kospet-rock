import vm from "node:vm";
import { C16Bangle, MemoryStorage } from "../compat/runtime.js";
import { VirtualDisplay } from "../graphics/virtual-display.js";
import { enhanceCommands } from "../graphics/enhancement.js";
import { VirtualClock } from "./virtual-clock.js";

const noop = new Proxy(function () {}, { get: (_, key) => key === "then" ? undefined : noop, apply: () => noop, construct: () => ({}) });
const base64 = value => Buffer.from(value, "base64").toString("binary");
// Espruino's Date() returns a Date object even without `new`; browser/Node
// Date() returns a string. Apps commonly rely on the Espruino behaviour.
const EspruinoDate = function (...args) { return new Date(...args); };
EspruinoDate.prototype = Date.prototype;
EspruinoDate.now = Date.now;
EspruinoDate.parse = Date.parse;
EspruinoDate.UTC = Date.UTC;

/** Runs app initialization in a restricted VM context. No Node globals are exposed. */
export function executeApp({ id, source, files = [], storage = new MemoryStorage(), timeout = 80, advanceMs = 1000, renderMode = "original", adaptiveSafe = false } = {}) {
  const bangle = new C16Bangle({ mockSensors: true, storage }); const clock = new VirtualClock(); const watches = new Map(); const missingModules = new Set(); const moduleCache = new Map(); let nextId = 1; let context;
  const moduleSource = new Map(files.filter(file => typeof file?.content === "string").map(file => [file.name, file.transpiled ?? file.content]));
  const require = name => {
    if (name === "Storage") return storage;
    if (name === "locale") return { time: date => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`, date: date => date.toDateString(), dow: date => date.toDateString().slice(0, 3), month: date => date.toDateString().split(" ")[1] };
    if (name.startsWith("Font")) return { add: target => { target.prototype = target.prototype || {}; return target; } };
    if (["Layout", "heatshrink"].includes(name)) return noop;
    const filename = moduleSource.has(name) ? name : moduleSource.has(`${name}.js`) ? `${name}.js` : undefined;
    if (filename) {
      if (moduleCache.has(filename)) return moduleCache.get(filename).exports;
      const module = { exports: {} }; moduleCache.set(filename, module);
      try {
        // Module source is package-controlled and runs in the same restricted
        // context as the app; it gets only Espruino-style CommonJS bindings.
        const wrapped = new vm.Script(`(function(require,exports,module){${moduleSource.get(filename)}\n})`, { filename });
        wrapped.runInContext(context, { timeout })(require, module.exports, module);
      } catch (error) {
        missingModules.add(`${name} (load error: ${error.message})`);
        return noop;
      }
      return module.exports;
    }
    missingModules.add(String(name)); return noop;
  };
  const graphics = new Proxy(bangle.g, { get(target, key) { if (key in target) { const value = target[key]; return typeof value === "function" ? value.bind(target) : value; } if (typeof key === "string" && (key.startsWith("setFont") || key === "drawArc" || key === "fillArc")) return () => graphics; return undefined; } });
  const Graphics = { prototype: {}, createArrayBuffer: (width, height, bpp = 16, options = {}) => { const display = new VirtualDisplay(width, height, "native"); display.bpp = bpp; display.options = options; display.buffer = ""; return display; }, createCallback: (width, height) => new VirtualDisplay(width, height, "native") };
  const button = { read: () => false, valueOf: () => 0 };
  const timer = (callback, delay, repeat = 0) => clock.schedule(callback, delay, repeat);
  const sandbox = Object.create(null);
  Object.assign(sandbox, {
    Bangle: bangle, g: graphics, Graphics, BTN: button, BTN1: button, BTN2: button, BTN3: button, BTNA: button, E: { clip: (value, min, max) => Math.max(min, Math.min(max, value)), getBattery: () => bangle.getBattery(), totalSteps: () => 0, showMenu: () => noop, showMessage: () => noop, showPrompt: () => Promise.resolve(false), showAlert: () => Promise.resolve(), toString: value => String(value), toFlatString: value => String(value), toArrayBuffer: value => new Uint8Array(Buffer.from(String(value), "binary")).buffer, getTime: () => 0, on: () => {}, removeListener: () => {} },
    require, atob: base64, btoa: value => Buffer.from(String(value), "binary").toString("base64"), setTimeout: (callback, delay) => timer(callback, delay), setInterval: (callback, delay) => timer(callback, delay, delay), clearTimeout: id => clock.clear(id), clearInterval: id => clock.clear(id), setWatch: callback => { const id = nextId++; watches.set(id, callback); return id; }, clearWatch: id => watches.delete(id),
    // Some catalogue apps use Bangle 3's iterable widget collection while
    // others key widgets by id. Arrays support both the empty simulated case.
    load: name => bangle.load(name), WIDGETS: [], Bluetooth: { println: () => {}, on: () => {}, setConsole: () => {} }, NRF: { getAddress: () => "C1:60:00:00:00:01", getSecurityStatus: () => ({ connected: false }), setAdvertising: () => {}, on: () => {} },
    process: { env: { BOARD: "C16_OPEN", HWVERSION: 2 }, memory: () => ({ usage: 0, total: 7000, history: 0, gc: 0 }) }, exports: {}, module: { exports: {} }, print: () => {}, getTime: () => clock.now / 1000, console: { log: () => {}, warn: () => {}, error: () => {} }, Math, Date: EspruinoDate, JSON, Array, String, Number, Boolean, RegExp, Error, Promise, Uint8Array, Uint16Array, ArrayBuffer, DataView
  });
  sandbox.global = sandbox; sandbox.globalThis = sandbox;
  context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  // Espruino objects expose a small EventEmitter API. Keep it in the isolated
  // realm so catalogue clock-info items can emit redraw events.
  new vm.Script(`Object.defineProperties(Object.prototype,{on:{enumerable:false,value:function(n,f){(this.__c16Events||(this.__c16Events={}))[n]=(this.__c16Events[n]||[]).concat(f);return this}},emit:{enumerable:false,value:function(n){var a=this.__c16Events&&this.__c16Events[n]||[],x=[].slice.call(arguments,1);a.forEach(function(f){f.apply(this,x)},this);return this}},removeListener:{enumerable:false,value:function(n,f){if(this.__c16Events&&this.__c16Events[n])this.__c16Events[n]=this.__c16Events[n].filter(function(x){return x!==f});return this}}})`).runInContext(context, { timeout });
  let error;
  try { new vm.Script(source, { filename: `${id}.js` }).runInContext(context, { timeout, microtaskMode: "afterEvaluate" }); } catch (caught) { error = { name: caught?.name || "Error", message: String(caught?.message || caught) }; }
  const eventErrors = [];
  for (const emit of [() => bangle.emitPhysicalTouch({ x: 120, y: 140 }), () => bangle.emitSwipe(1), () => bangle.setLCDPower(false), () => bangle.setLCDPower(true)]) {
    try { emit(); } catch (caught) { eventErrors.push({ name: caught?.name || "Error", message: String(caught?.message || caught) }); }
  }
  try { clock.advance(advanceMs); } catch (caught) { eventErrors.push({ name: caught?.name || "Error", message: String(caught?.message || caught) }); }
  const resources = { timers: clock.size, watches: watches.size, listeners: bangle.eventNames().length };
  clock.clearAll(); watches.clear(); bangle.removeAllListeners();
  return { id, executed: true, status: error || eventErrors.length ? "failed" : missingModules.size ? "degraded" : "passed", error: error || eventErrors[0], eventErrors, missingModules: [...missingModules].sort(), resources, commands: bangle.g.commands, physicalCommands: enhanceCommands(bangle.g.commands, renderMode, bangle.virtual, adaptiveSafe), renderMode, storage, virtualTimeMs: clock.now };
}
