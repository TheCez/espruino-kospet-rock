/* HRS3603 (I2C 0x44) heart-rate front end for the Kospet Rock. The port of our PebbleOS driver (hrs3603.c), which
 * follows the stock firmware: 16 Hz, 16 samples per interrupt on P1.08, DC loop on register 0x06, contact from the
 * second phase pair. The CPU wakes once a second instead of 25 times. C16HRM.js identifies the sensor (ID 0x23),
 * writes its registers and decides when to rest; this file samples and runs the estimator (c16_hrs_alg.c).
 *
 * Batches are read in the pin interrupt, like touch, into a queue; the estimator runs later, outside interrupts. */
#include <stdlib.h>
#ifndef C16_HOST_TEST
#include "jshardware.h"
#include "jstimer.h"
#include "jsi2c.h"
#include "jsdevices.h"
extern JshI2CInfo i2cInternal; // jswrap_bangle.c
#endif
#include "c16_hrs3603.h"
#include "c16_hrs_alg.h"

#define HRS_ADDR 0x44
#define HRS_INT 40             // P1.08
#define FS 16.0f
#define BATCH 16
#define FIFO_MAX 600000        // above: invalid sample (stock)
#define DC_HIGH 450000
#define DC_LOW 200000
#define DC_STEP 4              // at the start gain, index 6 (stock)
#define WORN_IR 5000
#define MOVED 819              // 100 mg
#define QN 64                  // 4 s: the longest JS stall without losing samples
#define ACCN 16

typedef struct { int32_t ppg; int16_t acc[3]; bool dc; } Sample;
static Sample q[QN];
static volatile uint8_t qHead, qTail;
static int16_t accHist[ACCN][3];
static uint8_t accIdx;
static int accMs = 80;
static int accRef[3], accNow[3];
static volatile bool pending;  // a batch waits for the bus
static bool dcChanged;
static IOEventFlags channel;  // of the sensor's interrupt
static uint8_t wornN, offN, oddBatches, pollN;
static JsSysTime tStart, tBatch;
static HrsAlg alg;
static bool algWorn;
C16HrsState c16hrsState;
#define S c16hrsState

static float msSince(JsSysTime t, JsSysTime now) { return (float)jshGetMillisecondsFromTime(now - t); }

/// First phase minus second of the pair at reg
static uint32_t phases(int reg, uint32_t *first) {
  unsigned char b[6] = {0};
  jsi2cReadReg(&i2cInternal, HRS_ADDR, reg, 6, b);
  uint32_t p0 = b[0] | (b[1]<<8) | ((uint32_t)b[2]<<16), p1 = b[3] | (b[4]<<8) | ((uint32_t)b[5]<<16);
  *first = p0;
  return p0 > p1 ? p0 - p1 : 0;
}

/// Once per batch, bus held: DC loop and skin contact
static void housekeeping(bool haveSignal) {
  uint32_t p0, ir = phases(0xA6, &p0);
  phases(0xA0, &p0);
  S.p0 = p0;
  S.ir = ir;
  if (p0) {
    uint8_t dc = S.dc;
    /* raise also without a valid sample: when saturated, every FIFO sample is invalid */
    if (p0 >= DC_HIGH && dc < 124) dc = (uint8_t)(dc + DC_STEP);
    else if (haveSignal && p0 <= DC_LOW && dc > 3) dc = (uint8_t)(dc - DC_STEP);
    if (dc != S.dc) {
      jsi2cWriteReg(&i2cInternal, HRS_ADDR, 0x06, dc);
      S.dc = dc;
      dcChanged = true;
    }
  }
  if (ir > WORN_IR) {
    offN = S.off = 0;
    if (!S.worn && ++wornN >= 2) S.worn = true;
  } else {
    wornN = 0;
    if (S.off < 255) S.off++;
    if (S.worn && ++offN >= 2) S.worn = false;
  }
}

/// Queue a sample taken `ageMs` ago with the acceleration at that time
static void push(int32_t ppg, float ageMs) {
  uint8_t next = (uint8_t)((qHead + 1) % QN);
  if (next == qTail) return; // JS stalled for 4 s
  int back = (int)(ageMs / (float)accMs + 0.5f);
  if (back > ACCN-1) back = ACCN-1;
  int16_t *a = accHist[(accIdx + ACCN - back) % ACCN];
  Sample *s = &q[qHead];
  s->ppg = ppg;
  for (int i=0;i<3;i++) s->acc[i] = a[i];
  s->dc = dcChanged;
  dcChanged = false;
  qHead = next;
}

static void batch(void) {
  JsSysTime now = jshGetSystemTime();
  if (tBatch && msSince(tBatch, now) < 600) return; // the other edge of the same pulse
  if (!c16BusTake()) { pending = true; return; }    // read by the holder when it releases the bus
  if (tBatch) {
    float fs = BATCH * 1000.0f / msSince(tBatch, now);
    if (fs > 12.8f && fs < 20.0f) { oddBatches = 0; S.fs += 0.1f * (fs - S.fs); }
    else if (oddBatches < 255) oddBatches++;
  }
  tBatch = now;
  bool have = false;
  for (int i=0;i<BATCH;i++) {
    unsigned char d[3] = {0};
    jsi2cWriteReg(&i2cInternal, HRS_ADDR, 0x23, 1); // pop
    jsi2cReadReg(&i2cInternal, HRS_ADDR, 0x21, 3, d);
    int32_t v = d[0] | (d[1]<<8) | ((d[2]&0x1f)<<16);
    if (v > FIFO_MAX) v = 0;
    if (!i) have = v != 0;
    push(v, (float)(BATCH-1-i) * 1000.0f / S.fs);
  }
  housekeeping(have);
  c16BusRelease();
}

static void onInt(bool state, IOEventFlags flags) {
  (void)state; (void)flags;
  if (S.mode == 1) batch();
}

void c16hrs_bus_free(void) {
  if (!pending) return;
  pending = false;
  if (S.mode == 1) batch();
}

/// Without FIFO interrupts: one direct reading per 62.5 ms; a busy bus gives an invalid sample, so spacing stays right
static void poll(JsSysTime time, void *data) {
  (void)time; (void)data;
  int32_t v = 0;
  if (c16BusTake()) {
    uint32_t p0;
    v = (int32_t)phases(0xA0, &p0);
    if (!(++pollN % BATCH)) housekeeping(v != 0);
    c16BusRelease();
  }
  push(v, 0);
}

void c16hrs_stop(void) {
  if (S.mode == 1) {
    if (channel != EV_NONE) jshSetEventCallback(channel, 0); // or the next watch given this channel would never fire
    jshSetPinShouldStayWatched(HRS_INT, false);
    jshPinWatch(HRS_INT, false, JSPW_NONE);
  }
  if (S.mode == 2) jstStopExecuteFn(poll, NULL);
  S.mode = 0;
  pending = false;
}

static void newReference(void) {
  for (int i=0;i<3;i++) accRef[i] = accNow[i];
  S.moved = false;
}

void c16hrs_rest(void) {
  c16hrs_stop();
  S.away = true;
  S.worn = false;
  newReference();
}

static void startPolling(void) {
  c16hrs_stop();
  S.fs = FS;
  JsSysTime t = jshGetTimeFromMilliseconds(1000.0 / FS);
  if (jstExecuteFn(poll, NULL, t, (uint32_t)t, NULL)) S.mode = 2;
}

void c16hrs_start(void) {
  c16hrs_stop();
  S = (C16HrsState){ .fs = FS };
  newReference();
  qHead = qTail = wornN = offN = oddBatches = pollN = 0;
  dcChanged = algWorn = false;
  tBatch = 0;
  tStart = jshGetSystemTime();
  hrs_alg_init(&alg, FS);
  jshPinSetState(HRS_INT, JSHPINSTATE_GPIO_IN);
  jshSetPinShouldStayWatched(HRS_INT, true);
  channel = jshPinWatch(HRS_INT, true, JSPW_NONE);
  S.mode = 1;
  if (channel != EV_NONE) jshSetEventCallback(channel, onInt);
  else startPolling();
}

int c16hrs_process(int32_t *raw, int max) {
  S.fresh = false;
  /* no interrupt for 3 s, or not one per 16 samples: read the sensor directly instead */
  if (S.mode == 1 && (oddBatches >= 3 || msSince(tBatch ? tBatch : tStart, jshGetSystemTime()) > 3000)) startPolling();
  int n = 0;
  hrs_alg_set_fs(&alg, S.fs);
  if (S.worn && !algWorn) hrs_alg_init(&alg, S.fs); // just put on: start afresh
  algWorn = S.worn;
  while (qTail != qHead && n < max) {
    Sample *s = &q[qTail];
    HrsAlgOut out;
    if (s->dc) hrs_alg_dc_changed(&alg);
    if (hrs_alg_push(&alg, s->ppg, s->acc, &out) && S.worn) {
      S.fresh = true;
      S.bpm = out.bpm;
      S.confidence = out.confidence;
    }
    raw[n++] = s->ppg;
    qTail = (uint8_t)((qTail + 1) % QN);
  }
  if (!S.worn) S.bpm = S.confidence = 0;
  return n;
}

void c16hrs_accel(int x, int y, int z, int intervalMs) {
  accNow[0] = x; accNow[1] = y; accNow[2] = z;
  for (int i=0;i<3;i++) if (abs(accNow[i] - accRef[i]) > MOVED) S.moved = true;
  accMs = intervalMs;
  uint8_t n = (uint8_t)((accIdx + 1) % ACCN);
  for (int i=0;i<3;i++) accHist[n][i] = (int16_t)(accNow[i] * 125 / 1024); // mg
  accIdx = n;
}
