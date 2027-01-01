import test from "node:test";
import assert from "node:assert/strict";
import { C16Bangle, MemoryStorage } from "../src/compat/runtime.js";
import { viewportFor } from "../src/graphics/virtual-display.js";
import { AppManager } from "../src/installer/app-manager.js";
import { transpileApp } from "../src/compat/transpile/index.js";
import { renderPPM } from "../src/simulator/simulator.js";

test("176 square canvas is letterboxed on C16 and touch is inverse mapped", () => {
  assert.deepEqual(viewportFor({ width: 176, height: 176 }), { x: 0, y: 20, width: 240, height: 240, scaleX: 240 / 176, scaleY: 240 / 176 });
  const bangle = new C16Bangle();
  let event;
  bangle.on("touch", (...args) => { event = args; });
  assert.deepEqual(bangle.emitPhysicalTouch({ x: 120, y: 140 }), { x: 88, y: 88 });
  assert.deepEqual(event, [1, { x: 88, y: 88 }]);
  assert.equal(bangle.emitPhysicalTouch({ x: 5, y: 10 }), null);
});

test("missing sensors are safe, while deliberate mock mode is deterministic and marked", async () => {
  const unavailable = new C16Bangle();
  assert.equal(unavailable.setGPSPower(true), false);
  assert.equal(await unavailable.getPressure(), null);
  const mocked = new C16Bangle({ mockSensors: true });
  assert.equal(mocked.setGPSPower(true), true);
  assert.deepEqual(await mocked.getPressure(), { temperature: 20, pressure: 1013.25, altitude: 0, simulated: true });
  assert.deepEqual(mocked.getAccel(), { x: 0, y: 0, z: 1, simulated: true });
  assert.equal(mocked.setCompassPower(true), true); assert.equal(mocked.getCompass().simulated, true);
  assert.equal(mocked.setHRMPower(true), true); assert.equal(mocked.isHRMOn(), true);
});

test("transactional installer removes staging files and crash quarantine blocks launch", () => {
  const manager = new AppManager(new MemoryStorage());
  manager.install({ id: "clock", files: [{ name: "app.js", content: "Bangle.setUI();" }] });
  assert.equal(manager.canLaunch("clock"), true);
  assert.deepEqual(manager.storage.list(".stage/"), []);
  manager.quarantine("clock", new Error("widget failed"));
  assert.equal(manager.canLaunch("clock"), false);
});

test("lifecycle, lock, LCD and Storage compatibility methods have stable safe semantics", async () => {
  const storage = new MemoryStorage(); storage.writeJSON("settings.json", { bright: 0.5 });
  const bangle = new C16Bangle({ storage }); let powers = 0;
  bangle.on("lcdPower", () => powers++); bangle.setLCDPower(false); bangle.setLCDPower(true);
  assert.equal(powers, 2); assert.equal(bangle.isLCDOn(), true);
  assert.equal(bangle.setLocked(), true); assert.equal(bangle.isLocked(), true);
  assert.equal(bangle.setLCDBrightness(2), 1); assert.equal(await bangle.buzz(25), 25);
  assert.deepEqual(storage.readJSON("settings.json"), { bright: 0.5 });
  assert.equal(bangle.getOptions().wakeOnTouch, true);
  assert.equal(bangle.setOptions({ wakeOnTouch: false }).wakeOnTouch, false);
  const handle = storage.open("log", "w"); handle.write("one\ntwo");
  assert.equal(handle.getLength(), 7);
  const reader = storage.open("log"); assert.equal(reader.readLine(), "one"); assert.equal(reader.read(), "two");
});

test("modern nullish syntax transforms and virtual drawing has deterministic PPM output", async () => {
  const code = await transpileApp("const label = settings.title ?? 'C16'; g.drawString(label, 1, 1);");
  assert.doesNotMatch(code, /\?\?/);
  const bangle = new C16Bangle();
  bangle.g.clear().setColor(0xffff).fillRect(0, 0, 1, 1);
  const ppm = renderPPM(bangle.g);
  assert.match(ppm.subarray(0, 15).toString(), /^P6\n240 280\n255/);
  assert.equal(ppm.length, 15 + 240 * 280 * 3);
});
