import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readCatalogue, resolveDependencies } from "../src/installer/bangleapps.js";

const root = join(process.cwd(), "references/bangleapps/apps");
const entries = await readCatalogue(root);
const manifest = entries.map(entry => {
  const dependencies = resolveDependencies(entry, entries);
  const supports = entry.supports || [];
  return { id: entry.id, name: entry.name, type: entry.type || "app", supports, c16Eligible: supports.includes("BANGLEJS2"), version: entry.version, dependencies: dependencies.required, missingDependencies: dependencies.missing, storage: (entry.storage || []).map(file => ({ name: file.name, url: file.url, evaluate: !!file.evaluate, supports: file.supports })), tags: entry.tags || "", description: entry.description || "" };
});
const summary = { total: manifest.length, bangle2Eligible: manifest.filter(entry => entry.c16Eligible).length, bangle1Only: manifest.filter(entry => entry.supports.includes("BANGLEJS") && !entry.c16Eligible).length, types: Object.fromEntries([...new Set(manifest.map(entry => entry.type))].sort().map(type => [type, manifest.filter(entry => entry.type === type).length])) };
await mkdir(join(process.cwd(), "out/catalogue"), { recursive: true });
await writeFile(join(process.cwd(), "out/catalogue/manifest.json"), JSON.stringify({ generatedAt: new Date().toISOString(), summary, entries: manifest }, null, 2));
console.log(`CATALOGUE: ${summary.total} entries, ${summary.bangle2Eligible} Bangle.js 2 eligible`);
