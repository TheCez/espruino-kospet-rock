// C16Smart render modes, executed on the upstream engine against a 240x280 surface.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { engineAvailable, runApp } from "../src/simulator/engine.js";

before(() => { if (!engineAvailable()) execFileSync("bash", ["tools/build_host_espruino.sh"], { stdio: "inherit" }); });

/** Draw `app` under a mode, then return eval(probe) evaluated against the physical surface P. */
async function probe(mode, app, expr, adaptiveSafe = false) {
  const run = await runApp({ files: [{ name: "t.app.js", content: app }], main: "t.app.js", mode, adaptiveSafe, steps: [{ at: 50, action: "eval", code: `(function(P){if(g.flip)g.flip();return ${expr};})(__c16phys)` }], timeoutMs: 20000 });
  assert.deepEqual(run.errors, [], run.raw.slice(-1500));
  return run.evals[0];
}
// Physical pixel of P at (x,y): non-zero means drawn (we draw white on black).
const SETUP = 'g.setBgColor(0).clear();g.setColor(1,0,0);';
const px = "function(x,y){return P.getPixel(x,y)===P.toColor(1,0,0)?1:0;}";

test("enhanced maps the 176x176 virtual screen onto the centred 240x240 viewport", async () => {
  const r = await probe("enhanced", SETUP + "g.fillRect(0,0,175,175);", `(function(p){return [p(0,19),p(0,20),p(239,259),p(239,260),g.getWidth(),g.getHeight()];})(${px})`);
  assert.deepEqual(r, [0, 1, 1, 0, 176, 176]);
});

test("enhanced keeps virtual font metrics and draws text at native size", async () => {
  const r = await probe("enhanced", SETUP + 'g.setFont("Vector",22);', `[g.stringWidth("Hello"),g.getFontHeight(),g.getFont(),(function(){P.setFont("Vector",22);return P.stringWidth("Hello");})()]`);
  // Virtual metrics ~ unscaled upstream metrics for the same font; the physical font is s=240/176 larger.
  assert.equal(r[2], "Vector:22");
  assert.equal(r[0], r[3], "virtual stringWidth equals upstream's for the same virtual font");
  assert.ok(Math.abs(r[1] - 22) <= 1);
});

test("adaptive stretches positions to 240x280 but keeps circles round (adaptive-safe only)", async () => {
  const app = SETUP + "g.fillRect(0,0,175,175);g.setColor(0,0,1).fillCircle(88,88,40);";
  const safe = await probe("adaptive", app, `(function(p){return [p(0,0),p(239,279),p(120,140),p(120-50,140),p(120+50,140),p(120,140-50),p(120,140+50),p(120-60,140),p(120,140-60)];})(${px})`, true);
  // full-screen fill; circle of radius 40*240/176=54.5 is black inside on both axes equally.
  assert.deepEqual(safe, [1, 1, 0, 0, 0, 0, 0, 1, 1]);
  const unsafe = await probe("adaptive", app, `(function(p){return [p(0,0),p(0,20)];})(${px})`, false);
  assert.deepEqual(unsafe, [0, 1], "without adaptive-safe, adaptive falls back to the letterboxed viewport");
});

test("original renders into a real 176x176 buffer and flushes scaled into the viewport", async () => {
  const r = await probe("original", SETUP + "g.fillRect(0,0,87,175);", `(function(p){return [g.getWidth(),g.getBPP(),p(0,20),p(119,259),p(121,20),p(0,19)];})(${px})`);
  assert.deepEqual(r, [176, 4, 1, 1, 0, 0]);
});

test("real app font setters (Graphics.prototype.setFontX -> setFontCustom) are scaled once", async () => {
  const font = 'Graphics.prototype.setFontT=function(s){return this.setFontCustom(atob("//8="),65,2,8+((s||1)<<8));};';
  const r = await probe("enhanced", font + SETUP + 'g.setFont("T");', `[g.stringWidth("A"),(function(){P.setFontCustom(atob("//8="),65,2,8);return P.stringWidth("A");})()]`);
  assert.equal(r[0], 2, "virtual width of a 2px glyph stays 2"); assert.equal(r[1], 2);
});

test("enhanced facade overrides every upstream Graphics method (none run natively on it)", async () => {
  const names = "asBMP asImage asURL blendColor blit clear clearRect drawCircle drawCircleAA drawEllipse drawImage drawImages drawLine drawLineAA drawLineString drawPoly drawPolyAA drawRect drawString dump fillAnnulus fillCircle fillEllipse fillPoly fillPolyAA fillRect filter findFont flip floodFill getBPP getBgColor getColor getFont getFontHeight getFonts getHeight getModified getPixel getVectorFontPolys getWidth imageMetrics lineTo moveTo quadraticBezier reset saveScreenshot scroll setBgColor setClipRect setColor setFont setFont12x20 setFont14 setFont17 setFont22 setFont28 setFont6x15 setFontAlign setFontBitmap setFontCustom setFontPBF setFontVector setOffset setPixel setRotation setTheme stringMetrics stringWidth toColor transformVertices wrapString";
  const missing = await probe("enhanced", SETUP, `${JSON.stringify(names)}.split(" ").filter(function(n){return !g.hasOwnProperty(n);})`);
  assert.deepEqual(missing, []);
  const shown = await probe("enhanced", SETUP + 'E.showMessage("Hello C16","Title");', `[g.findFont("Hello",{w:100,h:30}).font.length>0]`);
  assert.deepEqual(shown, [true]);
});
