// Compatibility report + screenshot gallery on the upstream host engine.
//   node tools/run_compat_corpus.js            fast regression corpus (50 apps)
//   node tools/run_compat_corpus.js --all      every Bangle.js 2 catalogue entry (cached)
//   node tools/run_compat_corpus.js --ids a,b  selected apps
import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCatalogue, packageBangleApp, selectBangle2Corpus } from "../src/installer/bangleapps.js";
import { evaluatePackage, MODES, STEPS } from "../src/compat/evaluate.js";
import { ENGINE, engineAvailable } from "../src/simulator/engine.js";
import { Raster565, pngFromRaster } from "../src/simulator/raster.js";
import { renderGallery } from "../src/compat/gallery.js";

const args = process.argv.slice(2);
const root = join(process.cwd(), "references/bangleapps/apps"), out = join(process.cwd(), "out/compatibility");
if (!engineAvailable()) { console.error("Host engine missing: run `npm run host-engine`."); process.exit(2); }
const catalogue = await readCatalogue(root);
const eligible = catalogue.filter(e => (e.supports || []).includes("BANGLEJS2"));
const ids = args.includes("--ids") ? args[args.indexOf("--ids") + 1].split(",") : null;
const corpus = ids ? eligible.filter(e => ids.includes(e.id)) : args.includes("--all") ? eligible : selectBangle2Corpus(catalogue);
for (const d of ["png", "icons", "cache", "gallery"]) await mkdir(join(out, d), { recursive: true });

// Cache key: engine binary + harness/runtime sources + steps + package contents.
const toolHash = createHash("sha256").update(readFileSync(ENGINE)).update(readFileSync("src/simulator/engine.js")).update(readFileSync("src/compat/evaluate.js")).update(readFileSync("firmware/runtime/C16Smart.js")).update(JSON.stringify([MODES, STEPS])).digest("hex");
const png = (frame, name) => { const r = new Raster565(frame.width, frame.height); r.pixels.set(frame.buffer); return writeFile(join(out, "png", name), pngFromRaster(r)); };

async function evaluate(entry) {
  // clkinfo providers are rendered through the clock_info module (their real consumer).
  const pkg = await packageBangleApp(entry.type === "clkinfo" ? { ...entry, dependencies: { ...entry.dependencies, clock_info: "module" } } : entry, catalogue);
  const key = createHash("sha256").update(toolHash).update(JSON.stringify(pkg.files.map(f => [f.name, f.content, f.evaluate]))).digest("hex").slice(0, 16);
  const cacheFile = join(out, "cache", `${entry.id}.json`);
  if (existsSync(cacheFile)) { const cached = JSON.parse(await readFile(cacheFile, "utf8")); if (cached.key === key) return { ...cached.result, cached: true }; }
  const result = await evaluatePackage(entry, pkg);
  for (const [mode, run] of Object.entries(result.runs || {})) {
    run.screenshots = {};
    for (const frame of run.frames) { const name = `${entry.id}.${mode}.${frame.label}.png`; await png(frame, name); run.screenshots[frame.label] = { name, blank: frame.buffer.every(p => p === frame.buffer[0]) }; }
    delete run.frames;
  }
  if (entry.icon && existsSync(join(entry.directory, entry.icon))) { await copyFile(join(entry.directory, entry.icon), join(out, "icons", `${entry.id}.png`)); result.icon = `${entry.id}.png`; }
  await writeFile(cacheFile, JSON.stringify({ key, result }));
  return result;
}

const results = new Array(corpus.length); let next = 0, done = 0;
const workers = Array.from({ length: Math.max(1, availableParallelism() - 2) }, async () => {
  while (next < corpus.length) { const i = next++; results[i] = await evaluate(corpus[i]); if (++done % 25 === 0) console.log(`${done}/${corpus.length}`); }
});
await Promise.all(workers);

const count = key => results.reduce((t, r) => { t[r[key]] = (t[r[key]] || 0) + 1; return t; }, {});
const renders = results.reduce((t, r) => { const k = r.runs?.bangle2?.render || r.status; t[k] = (t[k] || 0) + 1; return t; }, {});
const summary = { apps: results.length, status: count("status"), render: renders, cached: results.filter(r => r.cached).length };
const report = { generatedAt: new Date().toISOString(), engine: "pinned upstream Espruino (Bangle.js 2 emulated, Linux) — simulated, not hardware", corpus: ids ? "selected" : args.includes("--all") ? "full-catalogue" : "fast-50", steps: STEPS, summary, results };
await writeFile(join(out, "report.json"), JSON.stringify(report, null, 1));
await writeFile(join(out, "gallery", "index.html"), renderGallery(report));
console.log(`COMPATIBILITY_REPORT: ${JSON.stringify(summary)}`);
