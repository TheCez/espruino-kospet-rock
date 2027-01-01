// Compile the E.compiledC blocks of BangleApps apps for C16 (same nRF52840 / Cortex-M4F as Bangle.js 2).
// The App Loader sends these blocks to espruino.com's compiler service, which refuses non-official boards and
// uploads `console.log("[ COMPILER MESSAGE ] ...")` in their place. C16Compat answers that call with the binaries
// built here (firmware/runtime/C16CompiledC.js). Own implementation of the documented approach (gfwilliams/
// EspruinoCompiler has no licence: inspected only, see docs/PROVENANCE.md): position-independent Thumb code, all
// sections in one blob, an entry-point table first, E.nativeCall(offset, signature, bin) per exported function.
// None of these apps call firmware exports (no EXPTR), so the binaries do not depend on the firmware build.
// Usage: node tools/compile_c_apps.mjs   (re-run after updating references/bangleapps)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const BIN = join(ROOT, "firmware/build/espruino/arm-gnu-toolchain-13.2.Rel1-x86_64-arm-none-eabi/bin");
if (!existsSync(join(BIN, "arm-none-eabi-gcc"))) { console.error("ARM toolchain missing: run bash tools/build_firmware.sh once"); process.exit(1); }
// app id -> storage files whose source contains E.compiledC (source path relative to the app folder)
const APPS = ["cards", "geissclk", "libqr", "mandel", "synthwave", "timeandlife", "viewstl", "warpdrive", "waternet"];
const LD = `ENTRY(entryPoint)
MEMORY { RAM (xrw) : ORIGIN = 0, LENGTH = 128K }
SECTIONS {
  .entrypoint : { . = ALIGN(4); *(.entrypoint) }
  .text : { . = ALIGN(4); *(.text) *(.text*) *(.rodata) *(.rodata*) . = ALIGN(4); *(.data) *(.data*) . = ALIGN(4);
            *(.bss) *(.bss*) *(COMMON) . = ALIGN(4); } >RAM
  /DISCARD/ : { *(.ARM.*) *(.comment) }
}
`;
const CFLAGS = ["-mlittle-endian", "-mthumb", "-mcpu=cortex-m4", "-mfloat-abi=softfp", "-mfpu=fpv4-sp-d16",
  "-nostdinc", "-nostdlib", "-fno-common", "-fno-exceptions", "-fdata-sections", "-ffunction-sections",
  "-flto", "-fno-fat-lto-objects", "-Wl,--allow-multiple-definition", "-fpic", "-fpie", "-fpermissive",
  "-std=c++17", "-Os", "-fno-tree-loop-distribute-patterns", "-x", "c++"];

function compile(c, tmp) {
  const names = [], sigs = [];
  for (const l of c.trim().split("\n")) {
    const t = l.trim(); if (!t.startsWith("//")) break;
    const m = /\/\/\s*(\w+)\s+(\w+)\(([^)]*)\)/.exec(t);
    if (!m) throw new Error("bad argspec: " + t);
    names.push(m[2]); sigs.push(`${m[1]}(${m[3].replace(/\s+/g, "")})`);
  }
  // GCC 13 turns copy/fill loops into memcpy/memmove/memset calls and -nostdlib provides none: small versions here
  // (-fno-tree-loop-distribute-patterns keeps them from being turned back into calls to themselves).
  const libc = `extern "C" {
void *memcpy(void *d, const void *s, unsigned int n) { unsigned char *D = (unsigned char*)d; const unsigned char *S = (const unsigned char*)s; while (n--) *D++ = *S++; return d; }
void *memmove(void *d, const void *s, unsigned int n) { unsigned char *D = (unsigned char*)d; const unsigned char *S = (const unsigned char*)s;
  if (D < S) while (n--) *D++ = *S++; else { D += n; S += n; while (n--) *--D = *--S; } return d; }
void *memset(void *d, int c, unsigned int n) { unsigned char *D = (unsigned char*)d; while (n--) *D++ = (unsigned char)c; return d; }
}
`;
  const src = c + "\n" + libc + `extern "C" { void *entryPoint[] __attribute__ ((section (".entrypoint"))) = {(void*)${names.join(",(void*)")}};}\n`;
  writeFileSync(join(tmp, "a.cpp"), src); writeFileSync(join(tmp, "l.ld"), LD);
  try { execFileSync(join(BIN, "arm-none-eabi-gcc"), [...CFLAGS, join(tmp, "a.cpp"), "-T", join(tmp, "l.ld"), "-o", join(tmp, "a.elf")], { stdio: ["ignore", "ignore", "pipe"] }); }
  catch (e) { throw new Error("gcc failed:\n" + String(e.stderr).split("\n").filter(l => /error|undefined reference/.test(l)).slice(0, 8).join("\n")); }
  execFileSync(join(BIN, "arm-none-eabi-objcopy"), ["-O", "binary", join(tmp, "a.elf"), join(tmp, "a.bin")]);
  const bin = readFileSync(join(tmp, "a.bin")), off = names.length * 4, fns = {};
  names.forEach((n, i) => { fns[n] = [bin.readInt32LE(i * 4) - off, sigs[i]]; });
  return { fns, bin: bin.subarray(off).toString("base64"), sha: createHash("sha256").update(c).digest("hex").slice(0, 16) };
}

const out = {}, report = [];
const tmp = mkdtempSync(join(tmpdir(), "c16cc-"));
try {
  for (const id of APPS) {
    const dir = join(ROOT, "references/bangleapps/apps", id), meta = JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8"));
    for (const f of meta.storage) {
      if (!f.url || f.evaluate || !/\.js$/.test(f.url)) continue;
      const s = readFileSync(join(dir, f.url), "latin1"), blocks = [...s.matchAll(/E\.compiledC\(`([\s\S]*?)`\)/g)].map(m => m[1]);
      if (!blocks.length) continue;
      try { out[f.name] = { app: id, v: meta.version, c: blocks.map(b => compile(b, tmp)) }; }
      catch (e) { report.push(`FAILED ${f.name} (${id}): ${e.message}`); continue; }
      report.push(`${f.name} (${id} ${meta.version}): ` + out[f.name].c.map(x => `${Object.keys(x.fns).join("/")} ${Buffer.from(x.bin, "base64").length}B`).join(", "));
    }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
const js = `/* Generated by tools/compile_c_apps.mjs from the pinned BangleApps (references/REVISIONS.tsv). Do not edit.
 * MIT: (c) 2019 Gordon Williams, Pur3 Ltd; QR codes (c) 2017 Richard Moore and Project Nayuki. See THIRD_PARTY.md.
 * Compiled E.compiledC blocks by Storage file: {app, v (app version), c:[{fns:{name:[offset,signature]}, bin, sha}]}. */
var D=${JSON.stringify(out)};
/** The functions of the i-th compiledC block of Storage file f, or undefined. */
exports.get=function(f,i){var e=D[f],b=e&&e.c[i];if(!b)return;var bin=(E.toFlatString||E.toString)(atob(b.bin)),o={};
  for(var n in b.fns)o[n]=E.nativeCall(b.fns[n][0],b.fns[n][1],bin);return o;};
exports.files=function(){return Object.keys(D);};
exports.info=function(f){return D[f]&&{app:D[f].app,v:D[f].v,blocks:D[f].c.length};};
`;
writeFileSync(join(ROOT, "firmware/runtime/C16CompiledC.js"), js);
console.log(report.join("\n")); console.log(`C16CompiledC.js ${js.length} bytes`);
