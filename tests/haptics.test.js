import test from "node:test";
import assert from "node:assert/strict";
import { HapticController } from "../src/haptics/controller.js";

class Clock {
  constructor() { this.jobs = []; this.next = 1; }
  setTimeout(fn, delay) { const id = this.next++; this.jobs.push({ id, fn, delay }); return id; }
  clearTimeout(id) { this.jobs = this.jobs.filter(job => job.id !== id); }
  run() { while (this.jobs.length) this.jobs.shift().fn(); }
}
test("haptics resolve after duration and never use PWM strength", async () => {
  const clock = new Clock(), states = [], h = new HapticController({ scheduler: clock, driver: on => states.push(on) });
  const result = h.buzz(40, 0.2); assert.deepEqual(states, [true]); clock.run(); assert.deepEqual(await result, { played: true }); assert.deepEqual(states, [true, false]);
});
test("disabled, overlapping and cancelled haptics are safe", async () => {
  const clock = new Clock(), states = [], h = new HapticController({ scheduler: clock, driver: on => states.push(on) });
  h.setEnabled(false); assert.deepEqual(await h.buzz(10), { played: false, reason: "disabled" });
  h.setEnabled(true); const first = h.buzz(10), second = h.notification(); assert.equal(states.filter(Boolean).length, 1); h.cancel();
  assert.deepEqual(await first, { played: false, reason: "cancelled" }); assert.deepEqual(await second, { played: false, reason: "cancelled" }); assert.equal(states.at(-1), false);
});
