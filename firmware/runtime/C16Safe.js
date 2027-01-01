// C16 Safe status screen, hardware test page and DFU entry (built into the C16_SAFE firmware).
// Pins as Jeffmer's working ROCK runtime: LCD SPI (D45/D44/D47/D3/D2), backlight D12, motor D6 (active low,
// held high), battery D30, charger D8, BTN1/BTN2, software I2C D14/D15 (touch CST816S 0x15, IRQ D32, reset D39;
// accelerometer SC7A20 0x18; HR sensor HX3603/HRS3603 0x44). D7 high (boot code) powers the I2C sensors.
// HR: ID read at start; the LEDs/AFE are only enabled on request (long press on the hardware page), only if the ID
// is 0x23, and switched off again after HR_MAX_MS.
// The ST7789 init sequence and the touch/accel register use are from Jeffmer WatchApps apps/main (MIT, see
// docs/PROVENANCE.md).
var LCD = { sck: D45, mosi: D44, dc: D47, cs: D3, rst: D2, bl: D12, rowstart: 24 };
var INIT = [ // [cmd, data] after reset + SLPOUT; Jeffmer lcd.js order
  [0x36, [0x00]], [0x3a, [0x05]], [0xb2, [0x0b, 0x0b, 0x33, 0x00, 0x33]], [0xb7, [0x11]], [0xbb, [0x35]],
  [0xc0, [0x2c]], [0xc2, [0x01]], [0xc3, [0x08]], [0xc4, [0x20]], [0xc6, [0x1f]], [0xd0, [0xa4, 0xa1]],
  [0xe0, [0xf0, 0x04, 0x0a, 0x0a, 0x08, 0x25, 0x33, 0x27, 0x3d, 0x38, 0x14, 0x14, 0x25, 0x2a]],
  [0xe1, [0xf0, 0x05, 0x08, 0x07, 0x06, 0x02, 0x26, 0x32, 0x3d, 0x3a, 0x16, 0x16, 0x26, 0x2c]],
  [0x21], [0x13], [0x29]];
var BL_TIMEOUT = 30000;
var blTimer, dfuTimer, blOn = false, own = false, page = 0, y = 0;
// Read before anything else: last boot stage left in GPREGRET2 by a C16 Open trace build (patch 0004; bit 7 =
// HardFault), and the reset reason (POWER.RESETREAS: 1 pin, 2 watchdog, 4 soft, 8 lockup, 0x10000 wake...).
// RESETREAS accumulates since power-on. Never write it from here: POWER belongs to the SoftDevice
// (sd_power_reset_reason_clr) and a direct poke32 faulted and hung the watch until a watchdog reset (hardware, 2026-11-15).
var lastBoot = peek32(0x40000520) & 0xff, resetReas = peek32(0x40000400);

// Hardware page state. Every driver failure is caught and shown, never thrown.
var I2CB, touchWatch, tN = 0, tT = 0, dragMode = false, dragTimer, touchDebug = false;
var hw = { touch: "-", acc: "-", hr: "-", hrOk: false, gest: "-", tx: -1, ty: -1, xyz: null };
// CST816S GestureID. 1/2 are swapped relative to the datasheet: on the Rock 0x01 is a downward swipe (hardware 2026-11-15).
var GEST = { 1: "down", 2: "up", 3: "left", 4: "right", 5: "tap", 11: "double", 12: "long" };

function cmd(c, d) {
  LCD.cs.reset(); LCD.dc.reset(); SPI1.write(c); LCD.dc.set();
  if (d) SPI1.write(d);
  LCD.cs.set();
}

function battery() { // Jeffmer/fanoush scale: Vbat = 4.2/0.6 * analogRead(D30)
  return { v: 7.0 * analogRead(D30), charging: !D8.read() };
}

function backlight(on) {
  if (!own) return;
  blOn = !!on; LCD.bl.write(blOn);
  if (blTimer) clearTimeout(blTimer);
  blTimer = on ? setTimeout(function () { blTimer = undefined; backlight(0); }, BL_TIMEOUT) : undefined;
}

function hex(n) { return ("0" + n.toString(16)).substr(-2); }
function rd(addr, reg, n) { I2CB.writeTo(addr, reg); return I2CB.readFrom(addr, n); }
function buzz(ms) { digitalPulse(D6, 0, Math.min(ms, 200)); } // bounded on/off pulse only (no PWM)

function line(s, col, font) {
  g.setColor(col || "#fff"); if (font) g.setFont(font); else g.setFont("6x8", 2);
  g.drawString(s, 8, y); y += font ? 34 : 20;
}

function batLine() {
  var b = battery();
  line("Bat " + b.v.toFixed(2) + "V" + (b.charging ? " CHG" : ""), b.charging ? "#0ff" : "#fff");
}

function drawStatus() {
  var d = new Date();
  var build = (function () { try { return require("C16Build").commit.slice(0, 8); } catch (e) { return "?"; } })();
  line("C16 SAFE", "#0f0");
  line("Espruino " + process.version, "#aaa");
  line("build " + build, "#aaa");
  line(("0" + d.getHours()).substr(-2) + ":" + ("0" + d.getMinutes()).substr(-2), "#fff", "Vector:30");
  batLine();
  line("BLE " + NRF.getAddress().substr(-5), "#aaa");
  // e.g. "Last 13! rr 2": stage 0x13, HardFault (!), watchdog reset. "-" = no C16 Open trace recorded.
  line("Last " + (lastBoot ? (lastBoot & 0x7f).toString(16) + (lastBoot & 0x80 ? "!" : "") : "-") + "  rr " + resetReas.toString(16), lastBoot ? "#f80" : "#aaa");
  line("Boot files: " + (require("Storage").list(/^\.boot/).map(function (f) { return f.substr(5); }).join(" ") || "none"), "#aaa");
  y += 6;
  line("BTN2 3s   = DFU", "#ff0");
  line("BTN1+2 5s = reset", "#ff0");
  line("BTN1 at reset,", "#ff0");
  line(" release <2s = DFU", "#ff0");
}

// Rows of the hardware page that update live (y of the 6x8x2 text row).
var Y_HR = 68, Y_GEST = 88, Y_ACC = 108;
function drawGest() {
  g.clearRect(0, Y_GEST, 239, Y_GEST + 17); y = Y_GEST;
  line("Gest " + hw.gest + (hw.tx >= 0 ? " " + hw.tx + "," + hw.ty : ""), "#0ff");
  if (hw.tx >= 0) g.setColor("#f00").fillCircle(hw.tx, hw.ty, 3); // trail stays until the page is redrawn
}
function drawAcc() {
  g.clearRect(0, Y_ACC, 239, Y_ACC + 17); y = Y_ACC;
  var a = hw.xyz;
  line(a ? a.map(function (v, i) { return "XYZ"[i] + (v < 0 ? "" : "+") + v.toFixed(2); }).join(" ") : "XYZ -", "#fff");
}
function drawHW() {
  line("HARDWARE", "#0f0");
  line("Touch " + hw.touch, "#aaa");
  line("Accel " + hw.acc, "#aaa");
  drawHR(); drawGest(); drawAcc(); y = 128;
  batLine();
  y += 6;
  line("Tap = red dot", "#ff0");
  line("2x tap   = buzz", "#ff0");
  line("Long hold= HR 60s", "#ff0");
  line("Swipe L/R= page", "#ff0");
  line("BTN1     = page", "#ff0");
  line("BTN2 3s  = DFU", "#ff0");
}

function draw() {
  if (!own) return;
  g.clear(); y = 8;
  if (page) drawHW(); else drawStatus();
  g.flip();
}

function readAccel() { // SC7A20 (LIS3DH-compatible), high-resolution +-2 g: 12-bit left-justified, 1 mg/LSB
  var a = rd(0x18, 0xa8, 6); // 0x28 | 0x80 auto-increment
  return [0, 2, 4].map(function (i) { var v = a[i] | (a[i + 1] << 8); return (v > 32767 ? v - 65536 : v) / 16000; });
}

// Heart rate. Register values are the vendor SDK defaults (hrs3603.c, Hrs3603_chip_enable order), as also used by
// Kaoron's MIT watchapps hrs.js: 25 Hz, HRS phase on green LED (LDR0), PS1 proximity on IR, TIA mode.
// (Kaoron's driver threw a ReferenceError at the 0x07 write, so 0x07 onward never reached the chip there.)
var HR_ON = [[0x1e, 0x00], [0x10, 0x00], [0x11, 0x05], [0x01, 0x07], [0x02, 0x07], [0x03, 0x0f], [0x04, 0x05],
  [0x08, 50], [0x09, 50], [0x1c, 25], [0x05, 0x00], [0x06, 0x00], [0x07, 0x21], [0x0a, 0xff], [0x0b, 0x73],
  [0xc4, 0xff], [0x0d, 0x61], [0x0c, 0x01], [0x0f, 0x00], [0x0e, 0x0f], [0x1b, 0x7f], [0xc2, 0x10], [0xc3, 0xff],
  [0x18, 0x03], [0x1a, 0x12], [0x13, 0x02], [0x12, 0x50], [0x20, 0x20]];
var HR_MAX_MS = 60000, HR_N = 128; // 128 samples at 25 Hz = 5.1 s (88 used after the 1.6 s band-pass)
var hrTimer, hrStopTimer, hrBuf = [], hrT = [], hrRaw = 0, hrBpm = 0, hrN = 0, hrPrint = false;

// Heart rate from the PPG: derivative filter, then autocorrelation over lags 7..37 samples; bpm = 60 * rate / lag with
// the measured sample rate. Chosen on the two hardware hrLog recordings (2026-11-15):
// - The beat is a sharp drop after a slow rise. A 3-sample-average derivative keeps it and removes drift and slow
//   wander; band-pass filters let the wander through and gave half-rate answers (44-54 bpm) in some windows.
// - The first local peak at >=50% of the maximum wins, so a double-period repeat can't halve the rate.
// - Timers run late: 445 reads in 20 s (22 Hz) instead of the nominal 25 Hz, so the window's real rate is used.
// - The autocorrelation sums run natively in E.convolve (p zero-padded: linear, not circular).
// Split into bpmPrep + one lag per bpmStep: doing it all at once stalled the 25 Hz sampling for ~0.6 s every 2 s.
function bpmPrep(b, rate) {
  var n = b.length, m = n - 4, x = new Float32Array(m), p = new Float32Array(2 * m), i;
  for (i = 0; i < m; i++) x[i] = (b[i] + b[i + 1] - b[i + 3] - b[i + 4]) / 3;
  var mean = E.sum(x) / m; // a steady ramp has a constant derivative: remove it
  for (i = 0; i < m; i++) x[i] = p[i] = x[i] - mean;
  return { x: x, p: p, m: m, R: [], lag: 6, rate: rate || 25 };
}
function bpmStep(j) { // true when finished; result in j.v
  if (j.lag <= 38) { j.R[j.lag] = E.convolve(j.x, j.p, j.lag) / (j.m - j.lag); j.lag++; return false; }
  var R = j.R, max = 0, i;
  for (i = 7; i <= 37; i++) if (R[i] > max) max = R[i];
  j.v = 0;
  if (max > 0) for (i = 7; i <= 37; i++) if (R[i] >= 0.5 * max && R[i] >= R[i - 1] && R[i] >= R[i + 1]) { j.v = Math.round(60 * j.rate / i); break; }
  return true;
}
function bpm(b, rate) { var j = bpmPrep(b, rate); while (!bpmStep(j)); return j.v; } // synchronous form (console, tests)

function drawHR() {
  g.clearRect(0, Y_HR, 239, Y_HR + 17); y = Y_HR;
  if (hrTimer) line("HR " + hrRaw + (hrBpm ? " ~" + hrBpm + "bpm" : " ..."), "#f44");
  else line("HR " + hw.hr, "#aaa");
}

function hrStart() {
  if (!hw.hrOk) return; // never write to an unidentified device
  try { HR_ON.forEach(function (c) { I2CB.writeTo(0x44, c[0], c[1]); }); } catch (e) { hw.hr = "ERR " + e.message; return; }
  hrBuf = []; hrT = []; hrBpm = 0; hrN = 0;
  var last = 0, job;
  hrTimer = setInterval(function () {
    var now = getTime();
    if (now - last < 0.03) return; // late timer catching up: the chip has no new sample yet
    last = now;
    try {
      var d = rd(0x44, 0xa0, 6); // phase 0 (LED on) and phase 1 (ambient), 24-bit little-endian
      var p0 = d[0] | (d[1] << 8) | (d[2] << 16), p1 = d[3] | (d[4] << 8) | (d[5] << 16);
      hrRaw = p0 > p1 ? p0 - p1 : 0;
      if (hrPrint) print(hrRaw); // hrLog(): every sample, for tuning bpm() on real wrist data
    } catch (e) { return; }
    hrBuf.push(hrRaw); hrT.push(now); if (hrBuf.length > HR_N) { hrBuf.shift(); hrT.shift(); }
    hrN++;
    if (job) { if (bpmStep(job)) { hrBpm = job.v; job = undefined; } } // one lag per sample
    else if (hrBuf.length == HR_N && !(hrN % 50)) job = bpmPrep(hrBuf, (HR_N - 1) / (hrT[HR_N - 1] - hrT[0])); // every 2 s, measured rate
    if (blOn && page && !(hrN & 7)) drawHR();
  }, 40);
  hrStopTimer = setTimeout(hrStop, HR_MAX_MS);
  if (page) drawHR();
}

function hrSleep() { // SDK Hrs3603_chip_disable: phases off, then sleep 50 ms later
  try { I2CB.writeTo(0x44, 0x01, 0x01); I2CB.writeTo(0x44, 0x02, 0x01); } catch (e) { }
  setTimeout(function () { try { I2CB.writeTo(0x44, 0x1a, 0x13); } catch (e) { } }, 50);
}

function hrStop() {
  if (hrTimer) hrTimer = clearInterval(hrTimer);
  if (hrStopTimer) hrStopTimer = clearTimeout(hrStopTimer);
  hrSleep();
  if (page && own) drawHR();
}

function onTouch() {
  var d;
  var now = getTime(); // flood guard: IRQ storms filled the event queue (FIFO_FULL, hardware 2026-11-15)
  if (now - tT > 1) { tT = now; tN = 0; }
  if (++tN > 20) { touchWatch = clearWatch(touchWatch); hw.touch += " IRQ flood: off"; print("C16Safe: touch IRQ flood, touch off"); return; }
  try { d = rd(0x15, 0x01, 6); } catch (e) { return; } // [gesture, points, xh, xl, yh, yl]
  var gest = d[0], fresh = gest != 0; // gesture-only IRQ (0xFA=0x11): one IRQ per gesture
  hw.tx = ((d[2] & 15) << 8) | d[3]; hw.ty = ((d[4] & 15) << 8) | d[5];
  if (fresh) hw.gest = GEST[gest] || hex(gest);
  if (!blOn) { backlight(1); draw(); return; } // touch-to-wake: the chip stays in standby, never deep sleep
  backlight(1); // restart the timeout
  if (!fresh) { if (page) drawGest(); return; }
  gesture(gest);
}

function gesture(gest) {
  if (gest == 11) buzz(80);
  if (gest == 12 && page) { if (hrTimer) hrStop(); else hrStart(); }
  if (gest == 3 || gest == 4) { page ^= 1; draw(); } else if (page) drawGest();
}

// Drag mode (touchMode(true)): the chip reports continuously while a finger is down (IrqCtl 0x60). Reacting to each
// report flooded the event queue (FIFO_FULL), so the IRQ only signals "finger down": the watch is dropped and the
// chip is polled at 20 Hz until the finger lifts, then the gesture is handled and the watch re-armed.
function onTouchDrag() {
  if (dragTimer) return;
  touchWatch = clearWatch(touchWatch);
  if (!blOn) { backlight(1); draw(); }
  var linger = 0, g0 = -1;
  dragTimer = setInterval(function () {
    var d;
    try { d = rd(0x15, 0x01, 6); } catch (e) { d = [0, 0, 0, 0, 0, 0]; }
    if (touchDebug) print("touch", d[0], d[1]);
    // The gesture register still holds the previous gesture when a new touch starts (tap, then double tap: the
    // double was missed on hardware). Only a value different from the one found at touch start is a new gesture.
    if (g0 < 0) g0 = d[0];
    hw.tx = ((d[2] & 15) << 8) | d[3]; hw.ty = ((d[4] & 15) << 8) | d[5];
    backlight(1);
    if (d[1]) { linger = 0; hw.gest = "drag"; if (page) drawGest(); return; } // finger still down
    // Finger up: the chip decides a double tap only after release, so keep polling up to 400 ms for its gesture.
    if ((!d[0] || d[0] == g0) && ++linger < 8) return;
    dragTimer = clearInterval(dragTimer);
    if (d[0] && d[0] != g0) { hw.gest = GEST[d[0]] || hex(d[0]); gesture(d[0]); }
    touchWatch = setWatch(onTouchDrag, D32, { repeat: true, edge: "falling" });
  }, 50);
}

function touchMode(drag, debug) { // console: touchMode(true) = finger tracking, touchMode(false) = gestures only
  dragMode = !!drag; touchDebug = !!debug; // touchMode(true, true) also prints [gesture, points] on every poll
  if (touchWatch) touchWatch = clearWatch(touchWatch);
  if (dragTimer) dragTimer = clearInterval(dragTimer);
  try { I2CB.writeTo(0x15, 0xfa, dragMode ? 0x60 : 0x11); } catch (e) { return "ERR " + e.message; }
  touchWatch = setWatch(dragMode ? onTouchDrag : onTouch, D32, { repeat: true, edge: "falling" });
  return dragMode ? "drag" : "gestures";
}

function hwStart() {
  try {
    I2CB = new I2C(); I2CB.setup({ scl: D14, sda: D15, bitrate: 200000 });
    pinMode(D32, "input");
    digitalPulse(D39, 0, 5); // touch reset
  } catch (e) { hw.touch = hw.acc = "ERR " + e.message; return; }
  print("C16Safe: I2C up");
  setTimeout(function () {
    try {
      hw.touch = "id " + hex(rd(0x15, 0xa7, 1)[0]) + " fw " + hex(rd(0x15, 0xa9, 1)[0]);
      I2CB.writeTo(0x15, 0xec, 0x01); // MotionMask: double-click gesture on
      // IrqCtl 0x11 = EnMotion|OnceWLP, Jeffmer's proven value. 0x70 (every touch report) flooded the event queue
      // (FIFO_FULL) on hardware. No 0xE5 deep sleep ever, so a tap still wakes the screen from standby.
      I2CB.writeTo(0x15, 0xfa, 0x11);
      touchWatch = setWatch(onTouch, D32, { repeat: true, edge: "falling" });
    } catch (e) { hw.touch = "ERR " + e.message; }
    print("C16Safe: touch " + hw.touch);
    try {
      hw.acc = "id " + hex(rd(0x18, 0x0f, 1)[0]); // SC7A20 answers 0x11
      // Jeffmer accel.js: 50 Hz XYZ, HPF off, no interrupts routed, BDU + high resolution.
      [[0x20, 0x47], [0x21, 0x00], [0x22, 0x00], [0x23, 0x88]].forEach(function (c) { I2CB.writeTo(0x18, c[0], c[1]); });
      setInterval(function () {
        if (!blOn || !page) return;
        try { hw.xyz = readAccel(); } catch (e) { hw.xyz = null; }
        drawAcc();
      }, 250);
    } catch (e) { hw.acc = "ERR " + e.message; }
    print("C16Safe: accel " + hw.acc);
    try { // HRS3603 chip ID register 0x00 = 0x23 (REFERENCES.md). No writes unless the ID is confirmed.
      rd(0x44, 0x00, 1); // the first access after power-up returns garbage (Kaoron, Espruino discussion #3272)
      var hid = rd(0x44, 0x00, 1)[0];
      hw.hrOk = hid == 0x23;
      hw.hr = "id " + hex(hid) + (hw.hrOk ? " HRS3603" : " unknown");
      if (hw.hrOk) hrSleep(); // the ID access may wake it (green LEDs pulsing on hardware 2026-11-15): SDK disable
    } catch (e) { hw.hr = "ERR " + e.message; }
    print("C16Safe: HR " + hw.hr);
    if (page) draw();
  }, 100);
}

// Web IDE helpers: one-line sensor reports to screenshot or copy (the panel has no framebuffer to capture).
function report() {
  var b = battery(), xyz;
  try { xyz = readAccel().map(function (v) { return +v.toFixed(3); }); } catch (e) { xyz = "ERR " + e.message; }
  var r = { t: Math.round(getTime()), touch: hw.touch, gest: hw.gest, xy: [hw.tx, hw.ty], accel: hw.acc, xyz: xyz,
    hr: hw.hr, hrRaw: hrTimer ? hrRaw : null, bpm: hrTimer && hrBpm ? hrBpm : null,
    bat: +b.v.toFixed(2), chg: b.charging, rr: resetReas.toString(16), mem: process.memory(false).free };
  print(JSON.stringify(r));
  return r;
}
function hrLog(sec) { // console: hrLog(20) prints every raw HR sample (25/s) while wearing the watch, then stops
  if (!hrTimer) hrStart();
  hrPrint = true;
  setTimeout(function () { hrPrint = false; hrStop(); }, (sec || 20) * 1000);
}
function sensorLog(sec, withHR) { // e.g. sensorLog(20) or sensorLog(30, true) while wearing the watch
  if (withHR && !hrTimer) hrStart();
  var n = 0, i = setInterval(function () {
    report();
    if (++n >= (sec || 10) * 2) { clearInterval(i); if (withHR) hrStop(); }
  }, 500);
}

// Console: bench() -> full-screen fill time, then a fine test pattern (1-px lines, gradients, text) on which
// SPIM3 data corruption (nRF52840 anomaly 198) would show as stray pixels or shifted colours.
function bench() {
  if (!own) return "display not started";
  var n = 10, t = getTime();
  for (var i = 0; i < n; i++) g.setColor(i & 1 ? "#f00" : "#00f").fillRect(0, 0, 239, 279);
  g.flip();
  var dt = (getTime() - t) / n;
  g.clear();
  for (var x = 0; x < 240; x += 2) g.setColor(x & 2 ? "#fff" : "#000").drawLine(x, 0, x, 59); // 1-px stripes
  for (x = 0; x < 240; x++) {
    g.setColor(x / 239, 0, 0).drawLine(x, 62, x, 81); g.setColor(0, x / 239, 0).drawLine(x, 84, x, 103);
    g.setColor(0, 0, x / 239).drawLine(x, 106, x, 125);
  }
  g.setColor("#ff0").setFont("6x8", 2).drawString("SPI bench", 8, 140);
  var r = { msPerFrame: Math.round(dt * 1000), fps: +(1 / dt).toFixed(1) };
  g.setColor("#fff").drawString(r.msPerFrame + " ms/frame", 8, 165).drawString(r.fps + " fps full screen", 8, 190);
  g.setColor("#0f0").drawString("BTN1 = back", 8, 230);
  g.flip();
  print(r);
  return r;
}

function enterDFU() {
  if (own) { g.clear().setColor("#f00").setFont("6x8", 3).drawString("DFU...", 40, 120); g.flip(); }
  setTimeout(global.dfu, 300); // GPREGRET=1 + E.reboot(), defined by the firmware boot code
}

function buttons() {
  setWatch(function () { if (blOn) page ^= 1; backlight(1); draw(); }, BTN1, { repeat: true, edge: "rising", debounce: 30 });
  setWatch(function (e) {
    if (e.state) {
      backlight(1); draw();
      dfuTimer = setTimeout(function () { dfuTimer = undefined; if (BTN2.read() && !BTN1.read()) enterDFU(); }, 3000);
    } else if (dfuTimer) dfuTimer = clearTimeout(dfuTimer);
  }, BTN2, { repeat: true, edge: "both", debounce: 30 });
}

exports.start = function () {
  // Bring-up image: C16 Safe owns the watch. Storage boot code has already run (E 'init'); stop whatever it
  // left behind (e.g. old Jeffmer intervals/watches drawing to its own or a dummy g) and take the display.
  print("C16Safe: start");
  clearInterval(); clearTimeout(); clearWatch();
  own = true;
  global.report = report; global.sensorLog = sensorLog; global.hrLog = hrLog; global.touchMode = touchMode; global.bench = bench;
  pinMode(D8, "input_pullup");
  buttons();
  // The first panel init after power-up leaves the ST7789 blank on the SPIM3 build, at 8 MHz and at 32 MHz
  // alike, while any later init works (hardware 2026-11-15: cold boot blank, require("C16Safe").start() from the
  // console fixed it). So run the full SPI setup + reset + init twice; it costs ~0.3 s once at startup.
  SPI1.setup({ sck: LCD.sck, mosi: LCD.mosi, baud: 8000000 });
  global.g = lcd_spi_unbuf.connect(SPI1, { dc: LCD.dc, cs: LCD.cs, width: 240, height: 280, colstart: 0, rowstart: LCD.rowstart });
  panelInit(function () {
    panelInit(function () {
      backlight(1); draw(); print("C16Safe: display up");
      setInterval(function () { if (blOn && !page) draw(); }, 10000); // HW page: keep the touch trail
      // Sensors only after the status screen is up: an I2C failure can't cost the display or DFU paths.
      hwStart();
    });
  });
};

// SPI setup at 8 MHz, hardware reset, init sequence, blank all controller rows, then 32 MHz for drawing.
// No busy-waiting, so the idle loop keeps kicking the watchdog.
function panelInit(done) {
  SPI1.setup({ sck: LCD.sck, mosi: LCD.mosi, baud: 8000000 });
  digitalPulse(LCD.rst, 0, 10);
  setTimeout(function () {
    cmd(0x11); // SLPOUT
    setTimeout(function () {
      INIT.forEach(function (c) { cmd(c[0], c[1]); });
      // Blank all 240x320 controller rows: the 280-row window starts at row 24 and the rows just outside it
      // show uninitialised noise at the panel edge (hardware photo 2026-11-14). 32 x 4800 bytes.
      // g.flip() first flushes any pending lcd_spi_unbuf chunk; draw() starts with g.clear() (a fillRect), which
      // resets lcd_spi_unbuf's cached window, so this manual window can't leak into its setPixel runs.
      g.flip(); cmd(0x2a, [0, 0, 0, 239]); cmd(0x2b, [0, 0, 1, 63]);
      LCD.cs.reset(); LCD.dc.reset(); SPI1.write(0x2c); LCD.dc.set();
      var zero = new Uint8Array(4800);
      for (var i = 0; i < 32; i++) SPI1.write(zero);
      LCD.cs.set();
      // Drawing at 32 MHz (needs SPIM3, ESPR_USE_SPI3 builds; SPIM0 falls back to 8 MHz).
      SPI1.setup({ sck: LCD.sck, mosi: LCD.mosi, baud: 32000000 });
      done();
    }, 50);
  }, 130);
}
exports.enterDFU = enterDFU;
exports.hw = hw;
exports.onTouch = onTouch;
exports.onTouchDrag = onTouchDrag;
exports.bpm = bpm;
exports.hrStart = hrStart;
exports.hrStop = hrStop;
exports.page = function (p) { page = p; draw(); };
