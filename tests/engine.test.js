// Upstream Espruino Graphics engine tests. The engine binary is the pinned
// upstream interpreter (tools/build_host_espruino.sh); built on demand.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { engineAvailable, runApp, frameTo565, espruinoString, BANGLE2_PALETTE } from "../src/simulator/engine.js";
import { Raster565 } from "../src/simulator/raster.js";
import { VirtualDisplay } from "../src/graphics/virtual-display.js";

const APPS = new URL("../references/bangleapps/apps/", import.meta.url).pathname;
const GOLDEN = new URL("./fixtures/engine-fonts.json", import.meta.url).pathname;

before(() => { if (!engineAvailable()) execFileSync("bash", ["tools/build_host_espruino.sh"], { stdio: "inherit" }); });

/** Run code inside the engine as an installed app and return one eval() result. */
async function engineEval(setup, expression, files = []) {
  const run = await runApp({ files: [...files, { name: "t.app.js", content: setup }], main: "t.app.js", steps: [{ at: 50, action: "eval", code: expression }], timeoutMs: 20000 });
  assert.deepEqual(run.errors, [], run.raw.slice(-2000));
  assert.equal(run.evals.length, 1, run.raw.slice(-2000));
  return run.evals[0];
}

test("captured 3bpp frames decode exactly to the engine's own getPixel values", async () => {
  const scene = 'g.clear();for(var i=0;i<8;i++)g.setColor(i&4?1:0,i&2?1:0,i&1?1:0).fillRect(i*22,0,i*22+21,40);g.setColor(0).setFont("Vector",30).drawString("C16",10,60);g.setColor("#f0f").fillCircle(120,130,30);';
  const run = await runApp({ files: [{ name: "t.app.js", content: scene }], main: "t.app.js", steps: [{ at: 50, action: "capture", label: "s" }, { at: 60, action: "eval", code: "(function(){var a=new Uint8Array(176*176),p;for(var y=0;y<176;y++)for(var x=0;x<176;x++){p=g.getPixel(x,y);a[y*176+x]=((p>>15)&1)<<2|((p>>10)&1)<<1|((p>>4)&1);}return btoa(E.toString(a));})()" }], timeoutMs: 30000 });
  const frame = frameTo565(run.frames[0].image);
  assert.equal(frame.width, 176); assert.equal(frame.height, 176);
  const engine = [...Buffer.from(run.evals[0], "base64")].map(i => BANGLE2_PALETTE[i]);
  assert.deepEqual([...frame.buffer], engine);
  assert.ok(new Set(engine).size >= 8, "scene must exercise every 3-bit colour");
});

// Regression goldens are produced by upstream C itself; they pin behaviour so
// an upstream bump or engine-build change that alters any glyph is detected.
const FONT_REPORT = `global.fontReport=function(){
var fonts=["4x6","6x8","6x8:2","6x8:1x2","6x15","12x20","14","17","22","28","Vector:12","Vector:20","Vector:40"],r={};
var b=Graphics.createArrayBuffer(176,64,1,{msb:true}),c=Graphics.createArrayBuffer(176,64,2,{msb:true}),s="Ag1\\xe9!";
fonts.forEach(function(f){var o={};
 [[-1,-1,0],[0,0,0],[1,1,0],[0,0,1],[0,0,2],[0,0,3]].forEach(function(a,i){b.clear().setFont(f).setFontAlign(a[0],a[1],a[2]).drawString(s,88,32);o["a"+i]=E.CRC32(b.buffer);});
 b.clear().setClipRect(80,24,100,40).setFont(f).setFontAlign(0,0).drawString("WWW",88,32);o.clip=E.CRC32(b.buffer);b.setClipRect(0,0,175,63);
 c.clear().setColor(3).setBgColor(1).setFont(f).setFontAlign(0,0).drawString(s,88,32,true);o.solid=E.CRC32(c.buffer);
 c.clear().setColor(2).setBgColor(1).setFont(f).setFontAlign(0,0).drawString(s,88,32,false);o.transparent=E.CRC32(c.buffer);
 r[f]={w:b.stringWidth(s),h:b.getFontHeight(),ml:b.stringMetrics("A\\nBB"),crc:o};});
return r;};`;

test("built-in and vector fonts match upstream-generated golden pixels and metrics", async () => {
  const report = await engineEval(FONT_REPORT, "fontReport()");
  if (process.env.UPDATE_GOLDENS || !existsSync(GOLDEN)) writeFileSync(GOLDEN, JSON.stringify(report, null, 1) + "\n");
  const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
  assert.deepEqual(report, golden);
  // Sanity: metrics are real, distinct fonts (not a fallback font everywhere).
  assert.equal(report["6x8"].h, 8); assert.equal(report["6x15"].h, 15); assert.equal(report["12x20"].h, 20);
  assert.equal(report["6x8:2"].w, 2 * report["6x8"].w); assert.equal(report["6x8:1x2"].h, 16);
  assert.ok(report["Vector:40"].w > report["Vector:20"].w);
  assert.equal(new Set(Object.values(report).map(v => v.crc.a0)).size, Object.keys(report).length);
});

/** Render text through the legacy JS rasterizer for a cross-implementation comparison. */
function jsText(setFont, text) {
  const display = new VirtualDisplay(176, 64, "native"); setFont(display); display.setColor(0xffff).drawString(text, 2, 2);
  return new Raster565(176, 64).applyAll(display.commands).pixels;
}
const enginePixels = (setFont, text, files) => engineEval(`var b=Graphics.createArrayBuffer(176,64,16);b.setColor(0xffff);${setFont}b.drawString(${espruinoString(text)},2,2);global.px=function(){return btoa(E.toString(new Uint8Array(b.buffer)));};`, "px()", files).then(v => { const bytes = Buffer.from(v, "base64"); const out = []; for (let i = 0; i < bytes.length; i += 2) out.push((bytes[i] << 8) | bytes[i + 1]); return out; });

test("JS custom-font rasterizer matches upstream for a real BangleApps font (90sclk)", async () => {
  const src = readFileSync(APPS + "90sclk/app.js", "utf8");
  // Real call: setFontCustom(atob(..), 46, atob(widths), 58+(scale<<8)+(1<<16)) -> 2bpp antialiased.
  const call = src.match(/setFontCustom\((atob\("[^"]*"\)\s*,\s*\d+\s*,\s*atob\("[^"]*"\)\s*,[^;]*)\)\s*;/)[1].replace(/\bscale\b/g, "1");
  const args = new Function("atob", `return [${call}];`)(value => Buffer.from(value, "base64").toString("latin1"));
  assert.equal(args[3] >> 16, 1, "fixture is a 2bpp font");
  const text = String.fromCharCode(args[1] + 2, args[1] + 5, args[1] + 7);
  assert.deepEqual([...jsText(d => d.setFontCustom(...args), text)], await enginePixels(`b.setFontCustom(${call});`, text));
});

test("real BangleApps PBF fonts: JS rasterizer, Unicode lookup and missing glyphs match upstream", async () => {
  for (const [file, text] of [["fontext/font.pbf", "Hé Ωж"], ["boxclk/boxclk-brunoace.pbf", "12:34"]]) {
    const pbf = readFileSync(APPS + file, "latin1");
    const engine = await enginePixels(`b.setFontPBF(require("Storage").read("f.pbf"));`, text, [{ name: "f.pbf", content: pbf }]);
    assert.ok(engine.some(Boolean), `${file} must render pixels`);
    assert.deepEqual([...jsText(d => d.setFontPBF(pbf), text)], engine, file);
  }
  // A codepoint absent from the font: upstream draws nothing for it but keeps going.
  const pbf = readFileSync(APPS + "fontext/font.pbf", "latin1");
  const m = await engineEval(`global.f=require("Storage").read("f.pbf");`, `(function(){var b=Graphics.createArrayBuffer(8,8,1);b.setFontPBF(f);return [b.stringWidth("A"),b.stringWidth("A\\u4e2d"),b.stringWidth("AA"),b.getFontHeight()];})()`, [{ name: "f.pbf", content: pbf }]);
  assert.ok(m[0] > 0 && m[3] > 0); assert.equal(m[2], 2 * m[0]); assert.ok(m[1] >= m[0] && m[1] < m[2], `missing glyph width: ${m}`);
});

test("offscreen Graphics buffers: formats, palettes, transparency, rotation and scaling composite into g", async () => {
  const r = await engineEval(`global.t=function(){var out={};
 [1,2,4,8,16,24].forEach(function(bpp){var b=Graphics.createArrayBuffer(10,6,bpp);b.setColor(-1).fillRect(2,1,5,3);out["bpp"+bpp]=[b.getBPP(),b.buffer.byteLength,b.getPixel(3,2)!==0,b.getPixel(0,0)];});
 var p=Graphics.createArrayBuffer(4,4,2);p.setColor(1).fillRect(0,0,3,3);p.setColor(2).fillRect(1,1,2,2);
 g.clear(1).setBgColor(-1);g.drawImage({width:4,height:4,bpp:2,buffer:p.buffer,palette:new Uint16Array([0,0xF800,0x07E0,0]),transparent:0},10,10,{scale:2});
 out.pal=[g.getPixel(10,10),g.getPixel(12,12),g.getPixel(17,17)];
 var t=Graphics.createArrayBuffer(4,4,1);t.setColor(1).fillRect(0,0,1,3);
 g.setColor("#00f").setBgColor("#fff").clear(1).setColor("#00f");g.drawImage({width:4,height:4,bpp:1,buffer:t.buffer,transparent:0},50,50);
 out.trans=[g.getPixel(50,50),g.getPixel(53,50)];
 g.clear(1);g.drawImage(t.asImage("string"),80,80,{rotate:Math.PI/2});out.rot=[g.getPixel(80,78),g.getPixel(80,81)];
 var a=t.asImage();out.asImage=[a.width,a.height,a.bpp];
 out.img=g.imageMetrics(t.asImage("string"));return out;};`, "t()");
  for (const bpp of [1, 2, 4, 8, 16, 24]) { const [got, bytes, drawn, bg] = r[`bpp${bpp}`]; assert.equal(got, bpp); assert.equal(bytes, Math.ceil(10 * 6 * bpp / 8)); assert.equal(drawn, true); assert.equal(bg, 0); }
  // 4x4 2bpp: ring = index1 (red), centre 2x2 = index2 (green); scale 2 at (10,10).
  assert.deepEqual(r.pal, [0xf800, 0x07e0, 0xf800]);
  // Columns 0-1 rotated 90deg about the centre (80,80) land on rows 78-79; clear(1) reset fg to theme black.
  assert.deepEqual(r.rot, [0, 0xffff]);
  assert.equal(r.trans[0], 0x001f); assert.equal(r.trans[1], 0xffff, "transparent pixels keep the destination");
  assert.deepEqual(r.asImage, [4, 4, null], "upstream omits bpp when it is 1"); assert.deepEqual([r.img.width, r.img.height], [4, 4]);
});

test("real BangleApps offscreen-buffer clock renders through upstream Graphics (binwatch)", async () => {
  const { readCatalogue, packageBangleApp } = await import("../src/installer/bangleapps.js");
  const catalogue = await readCatalogue(APPS); const entry = catalogue.find(e => e.id === "binwatch");
  const pkg = await packageBangleApp(entry, catalogue); const main = pkg.files.find(f => /\.app\.js$/.test(f.name)).name;
  const run = await runApp({ files: pkg.files, main, steps: [{ at: 1200, action: "capture", label: "initial" }, { at: 1250, action: "eval", code: "process.memory(false).usage" }], timeoutMs: 20000 });
  assert.deepEqual(run.errors, []);
  const frame = frameTo565(run.frames[0].image);
  assert.ok(new Set(frame.buffer).size > 1, "frame must not be blank");
  assert.ok(run.evals[0] > 0);
});
