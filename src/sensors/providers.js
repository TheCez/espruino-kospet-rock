import { EventEmitter } from "node:events";

export class DeterministicSensorProvider extends EventEmitter {
  constructor(kind, value) { super(); this.kind = kind; this.value = Object.freeze({ ...value, simulated: true }); this.powered = false; this.state = "simulated"; }
  setPower(on) { this.powered = Boolean(on); if (this.powered) this.emit("data", this.value); return this.powered; }
  read() { return { ...this.value }; }
}

export class UnavailableSensorProvider extends EventEmitter {
  constructor(kind) { super(); this.kind = kind; this.state = "unavailable"; }
  setPower() { return false; }
  read() { return null; }
}

export const mockGPS = () => new DeterministicSensorProvider("gps", { fix: 0, lat: 0, lon: 0, alt: 0, speed: 0, course: 0, time: "1970-01-01T00:00:00.000Z", satellites: 0 });
export const mockPressure = () => new DeterministicSensorProvider("pressure", { temperature: 20, pressure: 1013.25, altitude: 0 });
export const mockCompass = () => new DeterministicSensorProvider("compass", { x: 0, y: 1, z: 0, heading: 0, dx: 0, dy: 1, dz: 0 });
export const mockHRM = () => new DeterministicSensorProvider("hrm", { bpm: 72, confidence: 100, raw: 0, src: "simulated" });
export const PhoneSensorProvider = Object.freeze({ state: "deferred", reason: "Phone BLE protocol is intentionally not implemented in phase 1." });
