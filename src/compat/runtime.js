import { EventEmitter } from "node:events";
import { VirtualDisplay, physicalToVirtual } from "../graphics/virtual-display.js";
import { mockGPS, mockPressure, mockCompass, mockHRM, UnavailableSensorProvider } from "../sensors/providers.js";

/** A deliberately small host model of Bangle's lifecycle-facing API. */
export class C16Bangle extends EventEmitter {
  constructor({ mockSensors = false, virtual = { width: 176, height: 176 }, storage = new MemoryStorage() } = {}) {
    super(); this.virtual = virtual; this.g = new VirtualDisplay(virtual.width, virtual.height); this.storage = storage;
    this.appRect = { x: 0, y: 24, w: virtual.width, h: virtual.height - 24, x2: virtual.width - 1, y2: virtual.height - 1 };
    this.lcdOn = true; this.locked = false; this.lcdTimeout = 10; this.brightness = 1; this.stepCount = 0; this.ui = undefined; this.widgetsLoaded = false;
    this.options = { wakeOnBTN1: true, wakeOnBTN2: true, wakeOnBTN3: true, wakeOnTouch: true, wakeOnTwist: true, twistThreshold: 819 };
    this.sensors = { gps: mockSensors ? mockGPS() : new UnavailableSensorProvider("gps"), pressure: mockSensors ? mockPressure() : new UnavailableSensorProvider("pressure"), compass: mockSensors ? mockCompass() : new UnavailableSensorProvider("compass"), hrm: mockSensors ? mockHRM() : new UnavailableSensorProvider("hrm") };
    for (const [kind, provider] of Object.entries(this.sensors)) provider.on("data", value => this.emit(kind === "pressure" ? "pressure" : kind === "gps" ? "GPS" : kind === "hrm" ? "HRM" : "mag", value));
  }
  setGPSPower(on) { return this.sensors.gps.setPower(on); } getGPSFix() { return this.sensors.gps.read(); }
  setBarometerPower(on) { return this.sensors.pressure.setPower(on); } getPressure() { return Promise.resolve(this.sensors.pressure.read()); }
  setCompassPower(on) { return this.sensors.compass.setPower(on); } getCompass() { return this.sensors.compass.read(); }
  setHRMPower(on) { return this.sensors.hrm.setPower(on); } isHRMOn() { return this.sensors.hrm.powered; }
  getAccel() { return { x: 0, y: 0, z: 1, simulated: true }; } getStepCount() { return this.stepCount; } getHealthStatus() { return { steps: this.stepCount, simulated: true }; }
  setUI(mode, callback) { this.ui = typeof mode === "object" ? mode : { mode, callback }; return this.ui; }
  load(name) { this.emit("load", name); return name; } showClock() { return this.load(this.storage.read(".clock") || "clock.app.js"); } showLauncher() { return this.load("launch.app.js"); }
  setLCDPower(on) { const next = Boolean(on); if (next !== this.lcdOn) { this.lcdOn = next; this.emit("lcdPower", next); } return this.lcdOn; }
  isLCDOn() { return this.lcdOn; } setLCDTimeout(seconds) { this.lcdTimeout = Math.max(0, Number(seconds) || 0); }
  setLCDBrightness(value) { this.brightness = Math.max(0, Math.min(1, Number(value))); return this.brightness; }
  setLocked(on = true) { const next = Boolean(on); if (next !== this.locked) { this.locked = next; this.emit("lock", next); } return this.locked; }
  isLocked() { return this.locked; } buzz(ms = 100) { return Promise.resolve(Math.max(0, Number(ms) || 0)); } beep(ms = 100) { return this.buzz(ms); }
  getOptions() { return { ...this.options }; } setOptions(options = {}) { Object.assign(this.options, options); return this.getOptions(); }
  getBattery() { return 50; } isCharging() { return false; } // Nominal host values, never hardware claims.
  loadWidgets() { this.widgetsLoaded = true; return this.storage.list(/\.wid\.js$/); } drawWidgets() { if (this.widgetsLoaded) this.emit("drawWidgets"); }
  emitPhysicalTouch(point) { const mapped = physicalToVirtual(point, this.virtual); if (mapped) this.emit("touch", 1, mapped); return mapped; }
  emitSwipe(direction) { this.emit("swipe", direction); } emitButton(button, state = true) { this.emit("button", button, state); }
}

export class MemoryStorage {
  constructor() { this.files = new Map(); }
  read(name) { return this.files.get(name); } write(name, value) { this.files.set(name, String(value)); return this; } erase(name) { this.files.delete(name); }
  list(pattern = /.*/) { const matches = name => pattern instanceof RegExp ? (pattern.lastIndex = 0, pattern.test(name)) : name.startsWith(pattern); return [...this.files.keys()].filter(matches).sort(); }
  readJSON(name, quiet = false) { try { const value = this.read(name); return value === undefined ? undefined : JSON.parse(value); } catch (error) { if (quiet) return undefined; throw error; } }
  writeJSON(name, value) { return this.write(name, JSON.stringify(value)); }
  getFree() { return 8 * 1024 * 1024; }
  open(name, mode = "r") {
    let offset = 0;
    if (mode === "w") this.erase(name);
    const read = length => {
      const value = this.read(name);
      if (value === undefined) return undefined;
      const result = length === undefined ? value.slice(offset) : value.slice(offset, offset + length);
      offset += result.length;
      return result;
    };
    return {
      read,
      readLine: () => {
        const value = read();
        if (value === undefined || value === "") return value;
        const newline = value.indexOf("\n");
        if (newline < 0) return value;
        offset -= value.length - newline - 1;
        return value.slice(0, newline);
      },
      write: value => { this.write(name, mode === "a" ? (this.read(name) || "") + String(value) : String(value)); offset = (this.read(name) || "").length; },
      getLength: () => (this.read(name) || "").length,
      erase: () => this.erase(name)
    };
  }
}

export class AppManager {
  constructor(storage = new MemoryStorage()) { this.storage = storage; this.active = undefined; }
  install(app) {
    if (!app?.id || !Array.isArray(app.files) || !app.files.every(file => file.name && typeof file.content === "string")) throw new TypeError("Invalid app package");
    const stage = `.stage/${app.id}/`; for (const file of app.files) this.storage.write(stage + file.name, file.content);
    try { for (const file of app.files) this.storage.write(file.name, this.storage.read(stage + file.name)); this.storage.writeJSON(`${app.id}.info`, { id: app.id, installed: true, files: app.files.map(file => file.name), dependencies: app.dependencies || [] }); }
    finally { for (const name of this.storage.list(stage)) this.storage.erase(name); }
  }
  launch(id) { if (!this.canLaunch(id)) throw new Error(`Cannot launch ${id}`); this.active = id; return this.storage.readJSON(`${id}.info`); }
  terminate() { this.active = undefined; } quarantine(id, error) { this.terminate(); this.storage.writeJSON(`${id}.crash`, { id, error: String(error), quarantined: true }); }
  canLaunch(id) { return !this.storage.read(`${id}.crash`) && Boolean(this.storage.read(`${id}.info`)); }
}
