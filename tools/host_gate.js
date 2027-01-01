import { mkdir, writeFile } from "node:fs/promises";
import { C16Bangle } from "../src/compat/runtime.js";
import { renderPPM } from "../src/simulator/simulator.js";
import { transpileApp } from "../src/compat/transpile/index.js";

const app = new C16Bangle({ mockSensors: true });
app.g.clear().setColor(0x07e0).fillRect(20, 20, 155, 155).setColor(0xffff).drawString("C16 Open", 35, 85);
await transpileApp("const value = options?.title ?? 'C16'; g.drawString(value, 0, 0);");
await mkdir("out", { recursive: true });
await writeFile("out/launcher-preview.ppm", renderPPM(app.g));
console.log("HOST_READY: transformed modern fixture and wrote out/launcher-preview.ppm (simulated only).");
