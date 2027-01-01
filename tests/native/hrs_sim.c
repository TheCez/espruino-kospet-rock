/* The real C16 heart-rate driver and estimator against a simulated HRS3603, bus, interrupt and accelerometer.
 * Prints one line per scenario; tests/native/hrs.test.js checks them. Synthetic signals: not proof of wrist accuracy. */
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
typedef int64_t JsSysTime; typedef int IOEventFlags; typedef struct { int x; } JshI2CInfo;
typedef void (*Cb)(bool, IOEventFlags); typedef void (*TFn)(JsSysTime, void *);
enum { EV_NONE = 0, JSPW_NONE = 0, JSHPINSTATE_GPIO_IN = 0 };
static JshI2CInfo i2cInternal;
static double now; static Cb cb; static TFn timerFn; static double timerNext, timerPer; static bool watched;
static JsSysTime jshGetSystemTime(void) { return (JsSysTime)(now * 1000); }
static double jshGetMillisecondsFromTime(JsSysTime t) { return t / 1000.0; }
static JsSysTime jshGetTimeFromMilliseconds(double m) { return (JsSysTime)(m * 1000); }
static void jshPinSetState(int p, int s) { (void)p; (void)s; }
static void jshSetPinShouldStayWatched(int p, bool w) { (void)p; (void)w; }
static IOEventFlags jshPinWatch(int p, bool w, int f) { (void)f; watched = w && p == 40; return w ? 7 : EV_NONE; }
static void jshSetEventCallback(IOEventFlags c, Cb f) { if (c == 7) cb = f; }
static bool jstExecuteFn(TFn f, void *u, JsSysTime t, uint32_t per, uint32_t *o) { (void)u; (void)t; (void)o; timerFn = f; timerPer = per / 1000.0; timerNext = now + timerPer; return true; }
static bool jstStopExecuteFn(TFn f, void *u) { (void)f; (void)u; timerFn = 0; return true; }
bool jsi2cReadReg(JshI2CInfo *i, int a, int reg, int n, unsigned char *d);
bool jsi2cWriteReg(JshI2CInfo *i, int a, int reg, int v);
#include "../../firmware/native/c16_hrs_alg.c"
#include "../../firmware/native/c16_hrs3603.c"

/* sensor */
static uint32_t fifo[256]; static int fh, ft, popped = -1; static uint8_t dcReg; static double led, contactV;
static uint32_t cur; static int busErrors; static bool busy;
bool c16BusTake(void) { if (busy) return false; busy = true; return true; }
void c16BusRelease(void) { busy = false; c16hrs_bus_free(); }
bool jsi2cReadReg(JshI2CInfo *i, int a, int reg, int n, unsigned char *d) {
  (void)i; if (!busy || a != 0x44) busErrors++;
  uint32_t v = reg == 0x21 ? (popped >= 0 ? fifo[popped] : 0x1fffff) : reg == 0xA0 ? cur : reg == 0xA6 ? (uint32_t)contactV + 1000 : 0, v2 = reg == 0xA6 ? 1000 : 0;
  for (int k = 0; k < n; k++) d[k] = k < 3 ? (v >> (8 * k)) & 255 : (v2 >> (8 * (k - 3))) & 255;
  return true;
}
bool jsi2cWriteReg(JshI2CInfo *i, int a, int reg, int v) {
  (void)i; if (!busy || a != 0x44) busErrors++;
  if (reg == 0x23) { if (ft != fh) { popped = ft; ft = (ft + 1) % 256; } else popped = -1; }
  if (reg == 0x06) dcReg = v;
  return true;
}
static uint32_t rng = 12345; static double rnd(void) { rng = rng * 1664525u + 1013904223u; return (rng >> 8) / 16777216.0 - 0.5; }

/* chipFs: the sensor's real rate; intWorks: interrupt wired; cadence: steps/min; busyTicks: accel reads hold the bus */
static void run(const char *name, double hr, double chipFs, bool intWorks, double cadence, double dc0, bool worn, double secs, int stallAt) {
  now = 0; fh = ft = 0; popped = -1; dcReg = 0; led = dc0; contactV = worn ? 20000 : 300; busErrors = 0; cb = 0; timerFn = 0; busy = false; rng = 12345;
  for (int k = 0; k < 16; k++) c16hrs_accel(0, 0, 8192, 80);
  c16hrs_start();
  double phase = 0, nextS = 1000 / chipFs, nextA = 80, nextJ = 1000, err = 0, first = 0; int n = 0, count = 0, good = 0, total = 0, maxoff = 0;
  for (; now < secs * 1000; now += 0.5) {
    if (now >= nextS) {
      nextS += 1000 / chipFs; phase += hr / 60 / chipFs;
      double ph = phase - floor(phase), t = now / 1000, ca = cadence / 60;
      double pulse = exp(-pow((ph - 0.15) * 60 / hr / 0.07, 2)) + 0.35 * exp(-pow((ph - 0.5) * 60 / hr / 0.09, 2));
      double mot = cadence ? 3000 * (sin(6.2832 * ca / 2 * t) + 0.6 * sin(6.2832 * ca * t + 1)) : 0;
      double v = led - dcReg * 8000.0 - (worn ? 2500 * pulse : 0) + mot + 300 * rnd();
      cur = v < 0 ? 0 : (uint32_t)v; fifo[fh] = cur; fh = (fh + 1) % 256;
      if (++count % 16 == 0 && intWorks && cb && watched) { cb(false, 7); cb(true, 7); } /* both edges */
    }
    if (timerFn && now >= timerNext) { timerNext += timerPer; timerFn(0, 0); }
    if (now >= nextA) {
      nextA += 80; double t = now / 1000, ca = cadence / 60;
      c16hrs_accel(cadence ? (int)(2867 * sin(6.2832 * ca / 2 * t)) : 0, cadence ? (int)(1638 * sin(6.2832 * ca * t + 1)) : 0, 8192 + (int)(40 * rnd()), 80);
    }
    /* the accelerometer read holds the bus across some interrupts: the batch must be read on release */
    if (((int)(now * 2)) % 160 == 0) c16BusTake();
    if (((int)(now * 2)) % 160 == 10 && busy) c16BusRelease();
    if (now >= nextJ && !(stallAt && now > stallAt * 1000 && now < stallAt * 1000 + 3000)) {
      nextJ = now + 1000; int32_t raw[64]; n = c16hrs_process(raw, 64); total += n;
      if (S.off > maxoff) maxoff = S.off;
      if (S.fresh && S.bpm) { if (!first) first = now / 1000; if (now > 20000) { err += fabs(S.bpm - hr); good++; } }
    }
  }
  printf("{\"name\":\"%s\",\"bpm\":%d,\"conf\":%d,\"mae\":%.2f,\"n\":%d,\"first\":%.1f,\"mode\":%d,\"fs\":%.2f,\"dc\":%d,\"p0\":%u,\"worn\":%s,\"off\":%d,\"moved\":%s,\"samples\":%d,\"busErrors\":%d,", name, S.bpm, S.confidence, good ? err / good : -1, good, first, S.mode, S.fs, S.dc, S.p0, S.worn ? "true" : "false", maxoff, S.moved ? "true" : "false", total, busErrors);
  c16hrs_rest(); bool still = S.away && !S.moved && !S.mode && !cb && !watched && !timerFn;
  c16hrs_accel(3000, 0, 7000, 80); printf("\"rest\":%s}\n", still && S.moved ? "true" : "false");
}
int main(void) {
  run("rest62", 62, 16, true, 0, 300000, true, 60, 0);
  run("fast150", 150, 16, true, 0, 300000, true, 60, 0);
  run("clock+4%", 75, 16.64, true, 0, 300000, true, 60, 0);
  run("walk", 95, 16, true, 110, 300000, true, 90, 0);
  run("bright", 70, 16, true, 0, 700000, true, 60, 0);
  run("noInt", 70, 16, false, 0, 300000, true, 60, 0);
  run("stall", 70, 16, true, 0, 300000, true, 60, 30);
  run("off", 70, 16, true, 0, 300000, false, 20, 0);
  return 0;
}
