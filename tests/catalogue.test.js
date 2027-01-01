import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readCatalogue, packageBangleApp, resolveDependencies, selectBangle2Corpus } from "../src/installer/bangleapps.js";
import { estimateTransfer } from "../src/graphics/transfer-model.js";
import { AppManager, MemoryStorage } from "../src/compat/runtime.js";
import { executeApp } from "../src/simulator/executor.js";
import { VirtualClock } from "../src/simulator/virtual-clock.js";
import { transpileApp } from "../src/compat/transpile/index.js";

const apps = join(process.cwd(), "references/bangleapps/apps");

test("SPI transfer model quantifies the buffered RGB444 / RGB565 memory tradeoff", () => {
  const rgb444 = estimateTransfer({ format: "rgb444" }); const rgb565 = estimateTransfer({ format: "rgb565" });
  assert.equal(rgb444.framebufferBytes, 33600); assert.equal(rgb565.framebufferBytes, 134400);
  assert.ok(rgb444.wireMs < rgb565.wireMs); assert.ok(estimateTransfer({ dirty: { x: 0, y: 0, width: 240, height: 20 } }).wireMs < 3);
});

test("at least 50 official Bangle.js 2 apps parse, package, and install transactionally", async () => {
  const catalogue = await readCatalogue(apps);
  const candidates = selectBangle2Corpus(catalogue);
  assert.equal(candidates.length, 50);
  const manager = new AppManager(new MemoryStorage()); const results = [];
  for (const entry of candidates) {
    const result = await packageBangleApp(entry, catalogue); results.push(result);
    assert.equal(result.diagnostics.length, 0, `${entry.id}: ${JSON.stringify(result.diagnostics)}`);
    manager.install(result); assert.equal(manager.canLaunch(entry.id), true);
  }
  assert.equal(results.length, 50);
  const dependent = catalogue.find(entry => entry.id === "analogquadclk");
  assert.ok(resolveDependencies(dependent, catalogue).resolved.some(entry => entry.id === "clock_info"));
  const bundled = await packageBangleApp(dependent, catalogue);
  assert.ok(bundled.files.some(file => file.name === "clock_info"), "dependency module is deployed with app package");
});

test("50 official applications execute initialization in the constrained compatibility runtime", async () => {
  const catalogue = await readCatalogue(apps), corpus = selectBangle2Corpus(catalogue); let attempted = 0;
  for (const entry of corpus) {
    const packaged = await packageBangleApp(entry, catalogue);
    const ownFiles = packaged.files.filter(file => file.owner === entry.id);
    const main = ownFiles.find(file => /\.(app|wid|boot)\.js$/.test(file.name)) || ownFiles.find(file => /\.js$/.test(file.name)) || ownFiles[0];
    assert.ok(main, `${entry.id} has no runnable JavaScript storage file`);
    const result = executeApp({ id: entry.id, source: main.transpiled ?? main.content, files: packaged.files }); attempted++;
    assert.equal(result.executed, true); assert.ok(Array.isArray(result.commands));
  }
  assert.equal(attempted, 50);
});

test("constrained execution loads bundled CommonJS modules without host require access", () => {
  const result = executeApp({
    id: "module-fixture",
    source: 'const helper=require("helper"); g.fillRect(helper.x,0,1,1);',
    files: [{ name: "helper", content: "exports.x=7;" }]
  });
  assert.equal(result.status, "passed");
  assert.equal(result.missingModules.length, 0);
  assert.equal(result.commands.find(command => command.op === "fillRect").x1, 7);
});

test("virtual clock runs due work deterministically and cancels intervals", () => {
  const clock = new VirtualClock(); let calls = 0;
  const interval = clock.schedule(() => calls++, 10, 10);
  assert.equal(clock.advance(35), 3); assert.equal(calls, 3);
  clock.clear(interval); assert.equal(clock.advance(100), 0);
});

test("Bangle CommonJS modules retain exports after syntax transformation", async () => {
  const moduleCode = await transpileApp("exports.answer = () => 42;", "fixture-module.js", "cjs");
  const result = executeApp({ id: "module-format", source: 'g.drawString(require("fixture").answer(),0,0);', files: [{ name: "fixture", content: moduleCode }] });
  assert.equal(result.status, "passed");
});
