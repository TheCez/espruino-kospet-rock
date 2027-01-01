/* SPDX-FileCopyrightText: 2026 Kospet Rock port contributors */
/* SPDX-License-Identifier: Apache-2.0 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

/**
 * @defgroup drivers_hrm_hrs3603_alg HRS3603 heart-rate estimator
 * @ingroup drivers_hrm_hrs3603
 * @brief Spectral heart-rate estimator for HRS3603 PPG, with accelerometer motion rejection.
 *
 * Modelled on the Kospet Rock stock firmware (MOY-NAY5-2.0.3, reverse-engineered 2026-11-25, see
 * reports/HRS3603_STOCK_RE.md): band-pass 0.6..3.6 Hz, 8 s window advanced every second,
 * spectrum over 40..200 BPM, accelerometer spectrum to recognise motion peaks, peak tracking.
 * Unlike the stock code it never invents or clamps readings into a "plausible" range, takes the
 * measured sample rate instead of assuming one, and derives confidence from the spectrum.
 *
 * Plain C, no OS dependencies: host-tested by tests/hrs-native.test.js (synthetic PPG).
 * @{
 */

/** Window: up to 8 s at up to 20 Hz. */
#define HRS_ALG_MAX_WIN 160U
/** BPM range searched. */
#define HRS_ALG_MIN_BPM 40
#define HRS_ALG_MAX_BPM 200
#define HRS_ALG_NBINS (HRS_ALG_MAX_BPM - HRS_ALG_MIN_BPM + 1)
/** Taps per accelerometer axis of the motion canceller. */
#define HRS_ALG_NLMS_TAPS 6

/** Biquad (direct form I). */
typedef struct {
  float b0, b1, b2, a1, a2;
  float x1, x2, y1, y2;
} HrsBiquad;

/** Estimator state (about 1.6 KB). */
typedef struct {
  float fs;          /**< sample rate in use, Hz */
  uint16_t win;      /**< window length in samples (8 s) */
  uint16_t hop;      /**< samples between estimates (1 s) */
  uint16_t head, filled, since;
  float ppg[HRS_ALG_MAX_WIN];
  int16_t acc[3][HRS_ALG_MAX_WIN];
  bool acc_seen;     /**< any accelerometer data in the window */
  HrsBiquad hp, lp, ahp[3], alp[3];
  /* preprocessing */
  int32_t prev, offset;
  bool dc_pending;   /**< the driver moved the DC offset: absorb the next step */
  uint32_t nsamples;
  uint16_t invalid_run;
  /* motion canceller (NLMS, accelerometer axes as reference) */
  float w[3][HRS_ALG_NLMS_TAPS];
  float u[3][HRS_ALG_NLMS_TAPS];
  float acc_pow;     /**< running band-limited acceleration power, mg^2 */
  /* tracking */
  float track;       /**< tracked BPM, 0: none */
  float out;         /**< reported BPM, 0: none */
  float cand;        /**< re-acquisition candidate */
  uint8_t cand_n;    /**< consecutive updates the candidate held */
  uint8_t lost;      /**< consecutive low-confidence updates */
} HrsAlg;

/** Result of an update. */
typedef struct {
  uint8_t bpm;        /**< 0: none */
  uint8_t confidence; /**< 0..100, from the spectrum */
  float bpm_raw;      /**< this update's estimate before output smoothing */
  float motion_mg;    /**< band-limited acceleration RMS, mg */
  float concentration;/**< share of band power around the chosen peak, 0..1 */
  bool motion_masked; /**< a peak was rejected as motion */
  bool harmonic_fix;  /**< the strongest peak was the 2nd harmonic */
} HrsAlgOut;

/** Start over at sample rate @p fs (Hz, 8..20). */
void hrs_alg_init(HrsAlg *a, float fs);

/** Update the sample rate to the measured one; keeps the window when the change is small. */
void hrs_alg_set_fs(HrsAlg *a, float fs);

/** The driver changed the optical DC offset: the next sample's step is not signal. */
void hrs_alg_dc_changed(HrsAlg *a);

/**
 * One PPG sample (0: invalid) with the accelerometer at the same moment (mg, watch axes;
 * @p acc may be nullptr). Returns true when a new estimate is in @p out (once per second).
 */
bool hrs_alg_push(HrsAlg *a, int32_t ppg, const int16_t *acc, HrsAlgOut *out);

/** @} */
