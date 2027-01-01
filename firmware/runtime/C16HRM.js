/* C16 heart rate: the Bangle.js HRM API (Bangle.setHRMPower, Bangle.isHRMOn, 'HRM' and 'HRM-raw' events) on the
 * Rock's HX3603/HRS3603 at 0x44, so Bangle.js heart-rate apps work. Sampling and the estimator are native
 * (firmware/native/c16_hrs3603.c); this module identifies the sensor, writes the stock firmware's registers (as our
 * PebbleOS driver, hardware-verified there) and switches the light off while the watch is not worn. */
var ADDR = 0x44;
/* stock base setup, then its heart-rate mode (gain index 6, LED code 2): register, value, ... */
var ON = [0x1e, 0x00, 0x1a, 0x12, 0x10, 0xd0, 0x11, 0x07, 0x01, 0x07, 0x02, 0x06, 0x03, 0x07, 0x04, 0x03, 0x08, 0x2a,
  0x09, 0x0a, 0x1c, 0x0f, 0x06, 0x00, 0x07, 0x11, 0x0a, 0x2f, 0x0b, 0x23, 0x0c, 0x07, 0xc4, 0xff, 0x0d, 0x57,
  0x0e, 0x0f, 0x1b, 0x7f, 0xc2, 0x10, 0xc3, 0x00, 0x18, 0x03, 0x13, 0x00, 0x1e, 0x02, 0x1f, 0x10, 0x20, 0x04,
  0x06, 0x00, 0x0c, 0x07, 0x0d, 0x67, 0x0b, 0x22, 0x03, 0x0f, 0x08, 0x18, 0x09, 0x0a, 0x0a, 0x8c, 0x01, 0x07,
  0x02, 0x06, 0x1c, 0x2f, 0x10, 0xd0, 0x11, 0x07, 0x13, 0x00];
var users = {}, timer, resting, since, limit, bpmNow = 0, conf = 0, hist = [];

function rd(reg) { return Bangle.c16i2cRd(ADDR, reg); }
function wr(reg, v) { Bangle.c16i2cWr(ADDR, reg, v); }
/** ID 0x23; the first access after power-up returns garbage. Nothing else is ever written. */
function present() { try { rd(0x00); return rd(0x00) == 0x23; } catch (e) { return false; } }

/** Confidence on Bangle.js's scale: >= 90 only when the last 3 clear estimates agree within 6 bpm. The Health app
 * measures until it sees 90; the spectral figure alone need not reach it on a good pulse. */
function stable(bpm, c) {
  if (!bpm || c < 40) { hist = []; return Math.min(c, 85); }
  hist.push(bpm); if (hist.length > 3) hist.shift();
  return hist.length == 3 && Math.max.apply(null, hist) - Math.min.apply(null, hist) <= 6 ? Math.max(c, 90) : Math.min(c, 85);
}
function dark() {
  try { wr(0x01, 0x01); wr(0x02, 0x01); setTimeout(function () { if (!timer || resting) try { wr(0x1a, 0x13); } catch (e) { } }, 50); } catch (e) { }
}
/** Light on. `batches`: seconds without skin contact before it goes out again. */
function look(batches) {
  for (var i = 0; i < ON.length; i += 2) wr(ON[i], ON[i + 1]);
  Bangle.c16hrs(1);
  resting = false; since = getTime(); limit = batches; hist = [];
  run(read, 1000);
}
/** Off the wrist: light out. One short look after 10 s if the watch has moved, or else once it moves. */
function rest() {
  Bangle.c16hrs(0, 1); resting = true; since = getTime(); conf = 0;
  dark();
  Bangle.emit("HRM", { bpm: 0, confidence: 0, worn: false, raw: [] });
  run(function () { if (getTime() - since >= 10 && Bangle.c16hrsRead().moved) look(2); }, 2000);
}
function run(fn, ms) { if (timer) clearInterval(timer); timer = setInterval(fn, ms); }
function read() {
  var s = Bangle.c16hrsRead(), i;
  if (s.fresh) {
    conf = stable(s.bpm, s.confidence);
    if (s.bpm) { bpmNow = s.bpm; if (Bangle.c16healthBpm) Bangle.c16healthBpm(s.bpm, conf); }
  }
  for (i = 0; i < s.raw.length; i++) Bangle.emit("HRM-raw", { raw: s.raw[i], filt: s.raw[i], bpm: bpmNow, confidence: conf });
  if (s.fresh) Bangle.emit("HRM", { bpm: s.bpm, confidence: conf, worn: true, raw: [].slice.call(s.raw), rate: s.rate });
  if (!timer) return; // a listener switched the sensor off
  if (s.worn) limit = 5;
  /* Contact but still and without a pulse for 25 s: something reflects the light (face up on a table) */
  if (s.off >= limit || (!s.moved && !s.bpm && getTime() - since > 25)) rest();
}
function start() {
  if (timer) return true;
  if (!Bangle.c16hrs || !present()) return false;
  var s = Bangle.c16hrsRead();
  bpmNow = 0; conf = 0;
  if (s.away && !s.moved) { rest(); since = 0; } // still where it was put down: no light at all
  else look(5);
  return true;
}
function stop() {
  if (timer) timer = clearInterval(timer);
  resting = false;
  if (Bangle.c16hrs) Bangle.c16hrs(0);
  dark();
}

/** Recorder for tuning on real wrist data: C16HRM.record(30) writes 30 s of raw PPG samples (16 Hz, one per line)
 * to c16hr.csv; read it in the Web IDE's Storage view and send it. */
exports.record = function (sec, done) {
  var f = require("Storage").open("c16hr.csv", "w"), left = Math.round((sec || 30) * 16);
  function on(h) { if (left <= 0) return; f.write(h.raw + "\n"); if (--left <= 0) { Bangle.removeListener("HRM-raw", on); Bangle.setHRMPower(0, "rec"); if (done) done(); } }
  Bangle.on("HRM-raw", on); return Bangle.setHRMPower(1, "rec");
};
/** At each app load (E 'init', after .boot0 requests): if nobody is using the sensor, make sure it is asleep. An app
 * switch restarts JS but not the chip, which could stay lit with nothing reading it (hardware 2026-11-15). */
exports.settle = function () {
  if (!timer && typeof Bangle.c16i2cRd == "function" && present()) stop();
};
exports.install = function () {
  // Native setHRMPower/isHRMOn exist on every Bangle build (no-ops without a HEARTRATE driver), so take them over
  // whenever the C16 sensor-bus helper is there (C16 firmware only).
  if (typeof Bangle.c16i2cRd != "function") return false;
  Bangle.setHRMPower = function (on, id) {
    id = id || "?";
    if (on) users[id] = 1; else delete users[id];
    var want = Object.keys(users).length > 0;
    if (want) { if (!start()) { users = {}; return false; } } else stop();
    return want;
  };
  Bangle.isHRMOn = function () { return !!timer; };
  /* Without a native HEARTRATE driver getHealthStatus() has no bpm, so faces printed NaN (Casio face, hardware
     2026-11-15). Bangle.js 2 always reports a number: the last measured bpm, 0 when none. */
  var gh = Bangle.getHealthStatus;
  Bangle.getHealthStatus = function (r) {
    var h = gh.call(Bangle, r) || {};
    if (h.bpm === undefined) { h.bpm = bpmNow; h.bpmConfidence = conf; }
    return h;
  };
  return true;
};
