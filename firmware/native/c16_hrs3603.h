/* HRS3603 heart-rate front end for C16 Open (see c16_hrs3603.c) */
#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct {
  uint8_t mode;       ///< 0 off, 1 sensor FIFO + interrupt, 2 polling
  bool worn;          ///< skin contact, two batches in a row
  uint8_t off;        ///< batches (1 s) in a row without contact
  bool away;          ///< was off the wrist when last used (kept across app loads)
  bool moved;         ///< moved > 100 mg since the last start or rest
  bool fresh;         ///< a new estimate since the last c16hrs_process()
  uint8_t bpm, confidence;
  float fs;           ///< measured sample rate, Hz
  uint8_t dc;
  uint32_t p0, ir;    ///< raw LED phase, contact reading
} C16HrsState;
extern C16HrsState c16hrsState;

void c16hrs_start(void);          ///< the sensor must be identified and set up already
void c16hrs_stop(void);
void c16hrs_rest(void);           ///< stop, and remember that the watch is off the wrist
/** Not from an IRQ: run the estimator on up to `max` queued samples, copied to raw; returns how many */
int c16hrs_process(int32_t *raw, int max);

/* hooks called from jswrap_bangle.c */
bool c16BusTake(void);
void c16BusRelease(void);
void c16hrs_bus_free(void);
void c16hrs_accel(int x, int y, int z, int intervalMs); ///< 8192 = 1 g
