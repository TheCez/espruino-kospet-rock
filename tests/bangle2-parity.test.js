// Bangle.js 2 build parity (user request 2026-11-15: "build everything from Bangle.js 2"). Every library and makefile
// entry of upstream BANGLEJS2.py is either in C16.py or excluded here with the reason. A new upstream entry fails this
// test until it is decided.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
const code = s => s.split("\n").filter(l => !/^\s*#/.test(l)).join("\n"); // ignore commented-out entries
const b2 = code(read("../references/espruino/boards/BANGLEJS2.py")), c16 = code(read("../firmware/board/C16.py"));
const libs = s => [...s.match(/'libraries'\s*:\s*\[([\s\S]*?)\]/)[1].matchAll(/'([A-Z0-9_]+)'/g)].map(m => m[1]);
const tokens = s => [...s.matchAll(/-D([A-Za-z0-9_]+)|^\s*'([A-Z_]+)=/gm)].map(m => m[1] || m[2]);

const EXCLUDED = {
  TERMINAL: "screen console made the watch reset every 5 s while disconnected",
  LCD_MEMLCD: "Bangle.js 2 memory LCD; the Rock has an ST7789 (LCD_SPI_UNBUF)",
  SWDCON: "RTT console over SWD; no SWD use",
  ESPR_OFFICIAL_BOARD: "not an official Espruino board",
  CONFIG_NFCT_PINS_AS_GPIOS: "rewrites UICR at boot",
  ESPR_LSE_ENABLE: "no 32 kHz crystal on the Rock (hung release 1)",
  SPIFLASH_READ2X: "dual-read flash wiring unverified on the Rock",
  BANGLEJS_Q3: "selects Bangle.js 2 hardware drivers; C16 uses C16_OPEN",
  HEARTRATE_VC31_BINARY: "VC31 sensor; the Rock has an HRS3603 (C16HRM + firmware/native, patches 0010/0013)",
  ESPR_STORAGE_INITIAL_CONTENTS: "C16 installs its own defaults",
  NRF_BOOTLOADER_NO_WRITE_PROTECT: "bootloader build option; we never flash a bootloader",
  BUTTONPRESS_TO_REBOOT_BOOTLOADER: "bootloader build option",
  ESPR_BOOTLOADER_SPIFLASH: "bootloader build option",
  BOOTLOADER_SETTINGS_FAMILY: "bootloader build option",
  ESPR_BATTERY_FULL_VOLTAGE: "set, with the Rock's own value",
};

test("C16 has every BANGLEJS2.py library or an explained exclusion", () => {
  const have = libs(c16), missing = libs(b2).filter(l => !have.includes(l) && !EXCLUDED[l]);
  assert.deepEqual(missing, []);
});
test("C16 has every BANGLEJS2.py define/make setting or an explained exclusion", () => {
  const have = new Set(tokens(c16)), missing = [...new Set(tokens(b2))].filter(t => !have.has(t) && !EXCLUDED[t]);
  assert.deepEqual(missing, []);
});
test("Bangle.js 2 built-in JS modules and sources are built into C16", () => {
  for (const f of ["Layout.min.js", "locale.min.js", "stepcount.c", "unistroke.c", "jswrap_unistroke.c"]) assert.ok(c16.includes(f), f);
});

// Precompiled E.compiledC blocks (tools/compile_c_apps.mjs): every entry is Thumb (odd) and inside its blob, and the
// app version matches the pinned BangleApps the blocks were compiled from.
test("C16CompiledC: valid Thumb entry points for the pinned BangleApps versions", () => {
  const src = read("../firmware/runtime/C16CompiledC.js"), D = JSON.parse(src.match(/var D=(\{.*\});/)[1]);
  assert.ok(Object.keys(D).length >= 7, Object.keys(D).join());
  for (const [f, e] of Object.entries(D)) {
    const meta = JSON.parse(read(`../references/bangleapps/apps/${e.app}/metadata.json`));
    assert.equal(e.v, meta.version, `${f} compiled from ${e.app} ${e.v}`);
    for (const b of e.c) { const n = Buffer.from(b.bin, "base64").length;
      for (const [k, [o]] of Object.entries(b.fns)) assert.ok((o & 1) && o > 0 && o < n, `${f} ${k} @${o}/${n}`); }
  }
});
