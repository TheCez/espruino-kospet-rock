import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { transpileApp } from "../compat/transpile/index.js";

const isJavaScript = name => /\.js$/.test(name);
// Modules compiled into Bangle.js 2 firmware (and the host engine).
export const BUILTIN_MODULES = ["Storage", "locale", "Layout", "heatshrink", "fs", "crypto", "Flash", "tensorflow", "Graphics", "E", "Bangle"];
const requiredModules = source => [...source.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)].map(match => match[1]);

export async function readCatalogue(root) {
  const directories = await readdir(root, { withFileTypes: true }); const entries = [];
  for (const directory of directories) {
    if (!directory.isDirectory()) continue;
    try { entries.push({ ...JSON.parse(await readFile(join(root, directory.name, "metadata.json"), "utf8")), directory: join(root, directory.name) }); } catch { /* non-app catalogue directory */ }
  }
  return entries.sort((a, b) => a.id.localeCompare(b.id));
}
export function resolveDependencies(entry, entries) {
  const index = new Map(entries.map(candidate => [candidate.id, candidate]));
  const required = Object.keys(entry.dependencies || {}).filter(id => ["module", "app", "type"].includes(entry.dependencies[id]));
  const resolved = required.map(id => index.get(id) || entries.find(candidate => candidate.type === id)).filter(Boolean);
  return { required, missing: required.filter(id => !index.has(id) && !entries.some(candidate => candidate.type === id)), resolved };
}
function dependencyClosure(entry, entries) {
  const ordered = [];
  const visiting = new Set();
  const visited = new Set();
  const index = new Map(entries.map(candidate => [candidate.id, candidate]));
  const visit = current => {
    if (visited.has(current.id)) return;
    if (visiting.has(current.id)) throw new Error(`Dependency cycle at ${current.id}`);
    visiting.add(current.id);
    for (const dependency of resolveDependencies(current, entries).resolved) visit(dependency);
    visiting.delete(current.id); visited.add(current.id); ordered.push(current);
  };
  visit(entry);
  return { ordered, index };
}
export function selectBangle2Corpus(entries, count = 50) {
  const seen = new Set();
  return entries.filter(entry => {
    const runnable = (entry.supports || []).includes("BANGLEJS2") && (entry.storage || []).some(file => file.url && /\.js$/.test(file.url));
    if (!runnable || seen.has(entry.id)) return false;
    seen.add(entry.id); return true;
  }).slice(0, count);
}
export async function packageBangleApp(entry, entries) {
  const dependencies = resolveDependencies(entry, entries); const files = []; const diagnostics = []; const seenNames = new Map();
  let closure;
  try { closure = dependencyClosure(entry, entries).ordered; } catch (error) { diagnostics.push({ file: "metadata.json", level: "error", message: String(error) }); closure = [entry]; }
  // `data` entries with a url are initial files the App Loader uploads too.
  for (const owner of closure) for (const item of [...(owner.storage || []), ...(owner.data || []).filter(d => d.url)]) {
    // Catalogue entries can carry Bangle 1 and Bangle 2 variants under the
    // same storage filename. A C16 package must select only the Bangle 2
    // variant instead of treating that intentional alternative as a collision.
    if (Array.isArray(item.supports) && !item.supports.includes("BANGLEJS2")) continue;
    if (!item.url || !item.name) continue;
    const path = resolve(owner.directory, item.url); if (!path.startsWith(resolve(owner.directory))) throw new Error(`Unsafe storage URL for ${owner.id}`);
    if (seenNames.has(item.name)) {
      diagnostics.push({ file: item.url, level: "error", message: `Storage name collision: ${item.name} from ${owner.id} and ${seenNames.get(item.name)}` });
      continue;
    }
    // Espruino storage is byte strings. Latin-1 preserves non-JS asset bytes
    // one-to-one while JavaScript stays UTF-8 for the transpiler.
    const content = await readFile(path, isJavaScript(item.name || item.url) && !item.evaluate ? "utf8" : "latin1");
    if (isJavaScript(item.name || item.url) && !item.evaluate) {
      // `content` is uploaded unmodified, like the App Loader (top-level code must stay global).
      // `transpiled` is only for the Node VM simulator; transpiling also validates syntax.
      try { files.push({ name: item.name, content, transpiled: await transpileApp(content, `${owner.id}/${item.url}`, owner.type === "module" || !/\.js$/.test(item.name) ? "cjs" : "iife"), owner: owner.id, encoding: "utf8" }); seenNames.set(item.name, owner.id); } catch (error) { diagnostics.push({ file: item.url, level: "error", message: String(error) }); }
    } else { files.push({ name: item.name, content, owner: owner.id, ...(item.evaluate ? { evaluate: true } : {}) }); seenNames.set(item.name, owner.id); }
  }
  // BangleApps' `modules/` holds shared modules that are commonly omitted from
  // app metadata. Bundle only static literal requires, after official metadata
  // dependencies, without attempting to rewrite arbitrary source.
  const bundledNames = new Set(files.map(file => file.name));
  // App Loader order (loadercore appinfo.js MODULE_URL): BangleApps modules/, then the
  // Espruino module repository (pinned EspruinoDocs modules/). Resolved transitively.
  const moduleDirs = [resolve(entry.directory, "../../modules"), resolve(entry.directory, "../../../docs/modules")];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (!isJavaScript(file.name) && !/-modules$/.test(file.owner)) continue;
    for (const moduleName of requiredModules(file.content)) {
      if (bundledNames.has(moduleName) || bundledNames.has(`${moduleName}.js`) || BUILTIN_MODULES.includes(moduleName)) continue;
      for (const directory of moduleDirs) {
        const path = resolve(directory, `${moduleName}.js`);
        if (!path.startsWith(`${directory}/`)) continue;
        try {
          const content = await readFile(path, "utf8");
          files.push({ name: moduleName, content, transpiled: await transpileApp(content, `modules/${moduleName}.js`, "cjs"), owner: directory.endsWith("docs/modules") ? "espruino-modules" : "bangleapps-modules", encoding: "utf8" });
          bundledNames.add(moduleName); break;
        } catch { /* try next source; native or unavailable modules stay unresolved */ }
      }
    }
  }
  return { id: entry.id, files, dependencies: dependencies.required, dependencyClosure: closure.map(item => item.id), diagnostics, status: diagnostics.length || dependencies.missing.length ? "partial" : "packaged", missingDependencies: dependencies.missing };
}
