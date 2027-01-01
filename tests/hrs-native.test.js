import test from "node:test"; import assert from "node:assert/strict";
import { execFileSync } from "node:child_process"; import { mkdtempSync, rmSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os";
// The device's own C code (firmware/native) on a simulated HRS3603.
test("native heart rate: rate, motion, FIFO interrupt, polling fallback, DC loop, contact, rest", () => {
  const dir = mkdtempSync(join(tmpdir(), "c16-hrs-")), src = new URL("native/hrs_sim.c", import.meta.url).pathname;
  let r;
  try {
    execFileSync("gcc", ["-O2", "-Wall", "-DC16_HOST_TEST", "-I", new URL("../firmware/native", import.meta.url).pathname, "-o", join(dir, "sim"), src, "-lm"], { stdio: ["ignore", "ignore", "inherit"] });
    r = Object.fromEntries(execFileSync(join(dir, "sim"), { encoding: "utf8" }).trim().split("\n").map(l => { const o = JSON.parse(l); return [o.name, o]; }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  for (const o of Object.values(r)) { assert.equal(o.busErrors, 0, o.name); assert.equal(o.rest, true, `${o.name}: resting releases the interrupt, movement is noticed`); }
  for (const k of ["rest62", "fast150", "clock+4%", "bright", "noInt", "stall"]) assert.ok(r[k].mae >= 0 && r[k].mae <= 2 && r[k].worn, JSON.stringify(r[k]));
  assert.ok(r.walk.mae >= 0 && r.walk.mae <= 5, JSON.stringify(r.walk));
  assert.ok(r.rest62.first <= 10 && r.rest62.conf >= 50 && !r.rest62.moved, JSON.stringify(r.rest62));
  assert.equal(r.rest62.mode, 1); assert.equal(r.noInt.mode, 2);
  assert.ok(Math.abs(r["clock+4%"].fs - 16.64) < 0.15);
  assert.ok(r.rest62.samples >= 16 * 57 && r.stall.samples >= 16 * 56, "no samples lost, also over a 3 s JS stall");
  assert.ok(r.bright.p0 < 450000 && r.bright.dc > 0, JSON.stringify(r.bright));
  assert.ok(!r.off.worn && r.off.off >= 5 && r.off.bpm === 0, JSON.stringify(r.off));
});
