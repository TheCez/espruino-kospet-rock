/* SPDX-FileCopyrightText: 2026 Kospet Rock port contributors */
/* SPDX-License-Identifier: Apache-2.0 */

/*
 * Spectral heart-rate estimator for the HRS3603 (see c16_hrs_alg.h). Structure follows the Kospet
 * Rock stock algorithm (FUN_000375c8 in MOY-NAY5-2.0.3): per-sample spike/DC-step handling and
 * band-pass, an 8 s window advanced every second, a PPG spectrum and an accelerometer spectrum,
 * peaks near accelerometer peaks treated as motion, and tracking of the previous rate. Our own:
 * Goertzel bins at 1 BPM (the stock zero-pads to 1.875 BPM), log-parabolic peak interpolation,
 * an explicit 2nd-harmonic check, confirmation before jumping away from the tracked rate, and a
 * confidence from spectral concentration and peak dominance (the stock forces values into
 * plausible ranges instead, which we deliberately do not copy).
 */

#include <math.h>
#include <string.h>

#include "c16_hrs_alg.h"

#define FMIN(a, b) ((a) < (b) ? (a) : (b))
#define FMAX(a, b) ((a) > (b) ? (a) : (b))
#define FABS(a) ((a) < 0.0f ? -(a) : (a))

#define prv_cos cosf
#define prv_sin sinf

#define PI_F 3.14159265f
#define BAND_LO_HZ 0.6f      /* 36 BPM */
#define BAND_HI_HZ 3.6f      /* 216 BPM */
#define WIN_S 8.0f           /* window, as the stock (128 samples at 16 Hz) */
#define FIRST_S 6.0f         /* first estimate once this much is buffered */
#define PPG_MAX 600000       /* stock: FIFO samples above are invalid */
#define STEP_MIN 10000       /* stock: a jump this large between samples is a DC step */
#define MOTION_MG 25.0f      /* band-limited RMS above which motion peaks are looked for */
#define TRACK_HOLD 8.0f      /* BPM around the tracked rate with full weight */
#define JUMP_BPM 15.0f       /* farther than this from the track needs confirmation */
#define JUMP_CONFIRM 3U      /* consecutive updates */
#define CONF_MIN 30U         /* below: the estimate does not move the track */
#define LOST_MAX 10U         /* low-confidence updates before the output is withdrawn */
#define NLMS_MU 0.02f        /* motion canceller step size at 16 Hz */
#define NLMS_MG 20.0f        /* it adapts above this band-limited acceleration */

static float s_hann[HRS_ALG_MAX_WIN];
static uint16_t s_hann_n;
static float s_p[HRS_ALG_NBINS], s_a[HRS_ALG_NBINS];

static void prv_bq_design(HrsBiquad *q, bool high, float f0, float fs) {
  const float w = 2.0f * PI_F * f0 / fs, c = prv_cos(w), alpha = prv_sin(w) / (2.0f * 0.70710678f);
  const float a0 = 1.0f + alpha;
  const float k = high ? (1.0f + c) / 2.0f : (1.0f - c) / 2.0f;

  q->b0 = k / a0;
  q->b1 = (high ? -2.0f * k : 2.0f * k) / a0;
  q->b2 = k / a0;
  q->a1 = -2.0f * c / a0;
  q->a2 = (1.0f - alpha) / a0;
  q->x1 = q->x2 = q->y1 = q->y2 = 0.0f;
}

static float prv_bq(HrsBiquad *q, float x) {
  const float y = q->b0 * x + q->b1 * q->x1 + q->b2 * q->x2 - q->a1 * q->y1 - q->a2 * q->y2;

  q->x2 = q->x1;
  q->x1 = x;
  q->y2 = q->y1;
  q->y1 = y;
  return y;
}

/* Start a high-pass at a steady input of @p x (no start-up step). */
static void prv_bq_prime(HrsBiquad *q, float x) {
  q->x1 = q->x2 = x;
}

static void prv_filters(HrsAlg *a) {
  prv_bq_design(&a->hp, true, BAND_LO_HZ, a->fs);
  prv_bq_design(&a->lp, false, BAND_HI_HZ, a->fs);
  for (int i = 0; i < 3; i++) {
    prv_bq_design(&a->ahp[i], true, BAND_LO_HZ, a->fs);
    prv_bq_design(&a->alp[i], false, BAND_HI_HZ, a->fs);
  }
}

void hrs_alg_init(HrsAlg *a, float fs) {
  memset(a, 0, sizeof(*a));
  a->fs = fs;
  a->win = (uint16_t)FMIN(WIN_S * fs + 0.5f, (float)HRS_ALG_MAX_WIN);
  a->hop = (uint16_t)(fs + 0.5f);
  prv_filters(a);
}

void hrs_alg_set_fs(HrsAlg *a, float fs) {
  /* Only the mapping of bins to BPM depends on it at 1-2 %; refilter on larger changes. */
  if (FABS(fs - a->fs) > 0.02f * a->fs) {
    const float track = a->track, out = a->out;

    hrs_alg_init(a, fs);
    a->track = track;
    a->out = out;
  } else {
    a->fs = fs;
  }
}

void hrs_alg_dc_changed(HrsAlg *a) {
  a->dc_pending = true;
}

/* Goertzel power of the windowed ring (float or int16) at @p w rad/sample. */
static float prv_goertzel_f(const float *r, uint16_t start, uint16_t n, uint16_t win, float w) {
  const float c = 2.0f * prv_cos(w);
  float s1 = 0.0f, s2 = 0.0f;
  uint16_t idx = start;

  for (uint16_t i = 0; i < n; i++) {
    const float s = r[idx] * s_hann[i] + c * s1 - s2;
    s2 = s1;
    s1 = s;
    if (++idx == win) {
      idx = 0;
    }
  }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}

static float prv_goertzel_i(const int16_t *r, uint16_t start, uint16_t n, uint16_t win, float w) {
  const float c = 2.0f * prv_cos(w);
  float s1 = 0.0f, s2 = 0.0f;
  uint16_t idx = start;

  for (uint16_t i = 0; i < n; i++) {
    const float s = (float)r[idx] * s_hann[i] + c * s1 - s2;
    s2 = s1;
    s1 = s;
    if (++idx == win) {
      idx = 0;
    }
  }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}

/* Sub-bin BPM of the peak at bin @p k (parabola through the magnitudes). */
static float prv_interp(const float *p, int k) {
  if (k <= 0 || k >= HRS_ALG_NBINS - 1) {
    return (float)(HRS_ALG_MIN_BPM + k);
  }
  const float l = sqrtf(p[k - 1]), c = sqrtf(p[k]), r = sqrtf(p[k + 1]);
  const float den = l - 2.0f * c + r;
  float d = (den < 0.0f) ? 0.5f * (l - r) / den : 0.0f;

  d = FMAX(-0.5f, FMIN(0.5f, d));
  return (float)(HRS_ALG_MIN_BPM + k) + d;
}

static int prv_bin(float bpm) {
  const int k = (int)(bpm + 0.5f) - HRS_ALG_MIN_BPM;

  return (k < 0) ? 0 : (k >= HRS_ALG_NBINS ? HRS_ALG_NBINS - 1 : k);
}

/* Largest value of @p p within +-@p r bins of @p bpm (0 outside the band). */
static float prv_near(const float *p, float bpm, int r) {
  if (bpm < HRS_ALG_MIN_BPM - r || bpm > HRS_ALG_MAX_BPM + r) {
    return 0.0f;
  }
  const int k = prv_bin(bpm);
  float m = 0.0f;

  for (int i = k - r; i <= k + r; i++) {
    if (i >= 0 && i < HRS_ALG_NBINS) {
      m = FMAX(m, p[i]);
    }
  }
  return m;
}

static float prv_energy(const float *p, float bpm, int r) {
  float e = 0.0f;

  if (bpm < HRS_ALG_MIN_BPM - r || bpm > HRS_ALG_MAX_BPM + r) {
    return 0.0f;
  }
  for (int i = prv_bin(bpm) - r; i <= prv_bin(bpm) + r; i++) {
    if (i >= 0 && i < HRS_ALG_NBINS) {
      e += p[i];
    }
  }
  return e;
}

#define MAX_PEAKS 8

static bool prv_estimate(HrsAlg *a, HrsAlgOut *out) {
  const uint16_t n = (a->filled < a->win) ? a->filled : a->win;
  const uint16_t start = (uint16_t)((a->head + a->win - n) % a->win);
  float pmax = 0.0f, amax = 0.0f, ptot = 0.0f, mot = 0.0f;

  if (s_hann_n != n) {
    for (uint16_t i = 0; i < n; i++) {
      s_hann[i] = 0.5f - 0.5f * prv_cos(2.0f * PI_F * (float)i / (float)(n - 1));
    }
    s_hann_n = n;
  }

  /* motion: band-limited acceleration RMS over the window */
  if (a->acc_seen) {
    for (uint16_t i = 0, idx = start; i < n; i++, idx = (uint16_t)((idx + 1) % a->win)) {
      for (int ax = 0; ax < 3; ax++) {
        mot += (float)a->acc[ax][idx] * (float)a->acc[ax][idx];
      }
    }
    mot = sqrtf(mot / (float)n);
  }
  const bool motion = a->acc_seen && mot > MOTION_MG;

  for (int k = 0; k < HRS_ALG_NBINS; k++) {
    const float w = 2.0f * PI_F * ((float)(HRS_ALG_MIN_BPM + k) / 60.0f) / a->fs;

    s_p[k] = prv_goertzel_f(a->ppg, start, n, a->win, w);
    s_a[k] = 0.0f;
    if (motion) {
      for (int ax = 0; ax < 3; ax++) {
        s_a[k] += prv_goertzel_i(a->acc[ax], start, n, a->win, w);
      }
      amax = FMAX(amax, s_a[k]);
    }
    pmax = FMAX(pmax, s_p[k]);
    ptot += s_p[k];
  }
  if (pmax <= 0.0f) {
    return false;
  }

  /* candidate peaks */
  float pk_bpm[MAX_PEAKS], pk_pow[MAX_PEAKS], pk_score[MAX_PEAKS], pk_mot[MAX_PEAKS];
  int np = 0;

  for (int k = 1; k < HRS_ALG_NBINS - 1; k++) {
    if (s_p[k] >= s_p[k - 1] && s_p[k] > s_p[k + 1] && s_p[k] >= 0.1f * pmax) {
      int slot = np;

      if (np == MAX_PEAKS) { /* keep the strongest */
        slot = 0;
        for (int i = 1; i < np; i++) {
          if (pk_pow[i] < pk_pow[slot]) {
            slot = i;
          }
        }
        if (pk_pow[slot] >= s_p[k]) {
          continue;
        }
      } else {
        np++;
      }
      pk_bpm[slot] = prv_interp(s_p, k);
      pk_pow[slot] = s_p[k] / pmax;
    }
  }
  if (np == 0) {
    return false;
  }

  /* motion: a PPG peak where the accelerometer also has one (cadence, or the PPG's 2nd harmonic
   * of half the cadence) is likely motion, unless it is where the rate already is */
  out->motion_masked = false;
  for (int i = 0; i < np; i++) {
    float m = 0.0f;

    if (motion && amax > 0.0f) {
      m = FMAX(prv_near(s_a, pk_bpm[i], 3), 0.7f * prv_near(s_a, pk_bpm[i] / 2.0f, 3)) / amax;
      m = FMIN(m, 1.0f);
      /* the rate may sit at the cadence (running): keep a tracked rate unless the match is
       * near-total */
      if (a->track > 0.0f && FABS(pk_bpm[i] - a->track) <= 6.0f && m < 0.8f) {
        m *= 0.5f;
      }
    }
    if (m > 0.3f) {
      out->motion_masked = true;
    }
    pk_mot[i] = m;
    pk_score[i] = pk_pow[i] * (1.0f - 0.85f * m);
  }

  /* strongest after motion rejection, and the choice with tracking */
  int g = 0, sel = 0;
  float best = -1.0f;

  for (int i = 1; i < np; i++) {
    if (pk_score[i] > pk_score[g]) {
      g = i;
    }
  }
  for (int i = 0; i < np; i++) {
    float s = pk_score[i];

    if (a->track > 0.0f) {
      const float d = FMAX(0.0f, FABS(pk_bpm[i] - a->track) - TRACK_HOLD);

      s *= FMAX(0.25f, 1.0f / (1.0f + (d / 15.0f) * (d / 15.0f)));
    }
    if (s > best) {
      best = s;
      sel = i;
    }
  }

  /* leave the track only for a strong peak that holds for several updates */
  if (a->track > 0.0f && FABS(pk_bpm[g] - a->track) > JUMP_BPM && pk_score[g] >= 0.7f) {
    if (a->cand > 0.0f && FABS(pk_bpm[g] - a->cand) <= 6.0f) {
      a->cand_n++;
    } else {
      a->cand_n = 1;
    }
    a->cand = pk_bpm[g];
    if (a->cand_n >= JUMP_CONFIRM) {
      sel = g;
      a->cand_n = 0;
    }
  } else {
    a->cand_n = 0;
  }

  /* Harmonics: a real rate has no energy below itself, so a substantial peak at 1/3 (with the
   * 2nd harmonic present too) or 1/2 of the chosen one means the chosen one is a harmonic
   * (narrow pulses at low rates, strong dicrotic notch). Motion peaks do not count. */
  float bpm = pk_bpm[sel];

  out->harmonic_fix = false;
  if (!(a->track > 0.0f && FABS(bpm - a->track) <= TRACK_HOLD)) {
    for (int k = 3; k >= 2 && !out->harmonic_fix; k--) {
      for (int i = 0; i < np; i++) {
        if (i == sel || pk_bpm[i] < HRS_ALG_MIN_BPM || pk_mot[i] >= 0.3f ||
            FABS((float)k * pk_bpm[i] - bpm) > 2.5f * (float)k ||
            pk_score[i] < 0.25f * pk_score[sel]) {
          continue;
        }
        if (k == 3 && prv_near(s_p, 2.0f * pk_bpm[i], 3) < 0.25f * pmax) {
          continue; /* a 1/3 peak alone is not a fundamental */
        }
        bpm = pk_bpm[i];
        sel = i;
        out->harmonic_fix = true;
        break;
      }
    }
  }

  /* confidence: how much of the band's power sits at the rate and its harmonic, and how far
   * the chosen peak stands above the next unrelated one */
  const float sig =
      prv_energy(s_p, bpm, 8) + prv_energy(s_p, 2.0f * bpm, 8) + prv_energy(s_p, 3.0f * bpm, 8);
  const float conc = FMIN(1.0f, sig / ptot);
  float second = 0.0f;

  for (int i = 0; i < np; i++) {
    const float b = pk_bpm[i];

    if (FABS(b - bpm) > 10.0f && FABS(b - 2.0f * bpm) > 10.0f && FABS(2.0f * b - bpm) > 10.0f) {
      second = FMAX(second, pk_score[i]);
    }
  }
  const float dom = (pk_score[sel] > 0.0f) ? FMAX(0.0f, 1.0f - second / pk_score[sel]) : 0.0f;
  float conf = 100.0f * FMAX(0.0f, FMIN(1.0f, (conc - 0.25f) / 0.5f)) * (0.5f + 0.5f * dom);

  /* a rate that coincides with motion cannot be told from it */
  conf *= 1.0f - pk_mot[sel];

  out->bpm_raw = bpm;
  out->motion_mg = mot;
  out->concentration = conc;
  out->confidence = (uint8_t)FMIN(100.0f, conf + 0.5f);

  if (out->confidence >= CONF_MIN) {
    a->track = (a->track > 0.0f) ? 0.5f * a->track + 0.5f * bpm : bpm;
    /* light output smoothing (about 2 s), no rate limits: a wrong value is not hidden */
    a->out = (a->out > 0.0f) ? a->out + 0.6f * (bpm - a->out) : bpm;
    a->lost = 0;
  } else if (++a->lost >= LOST_MAX) {
    a->track = 0.0f;
    a->out = 0.0f;
  }
  out->bpm = (uint8_t)(a->out + 0.5f);
  return true;
}

bool hrs_alg_push(HrsAlg *a, int32_t ppg, const int16_t *acc, HrsAlgOut *out) {
  int32_t x;

  if (ppg <= 0 || ppg > PPG_MAX) {
    if (a->nsamples == 0U) {
      return false;
    }
    x = a->prev; /* hold: keeps the window evenly spaced */
    a->invalid_run++;
  } else {
    x = ppg;
    a->invalid_run = 0;
  }

  if (a->nsamples == 0U) {
    a->offset = 0;
    prv_bq_prime(&a->hp, (float)x);
    for (int i = 0; acc != NULL && i < 3; i++) {
      prv_bq_prime(&a->ahp[i], (float)acc[i]); /* gravity is not motion */
    }
  } else if (a->dc_pending || x - a->prev > STEP_MIN || a->prev - x > STEP_MIN) {
    /* DC step (the driver moved register 0x06, or contact shifted): continue from where the
     * signal was, as the stock firmware does for jumps over 10000 */
    a->offset += x - a->prev;
  }
  a->dc_pending = false;
  a->prev = x;
  a->nsamples++;

  const float v = prv_bq(&a->lp, prv_bq(&a->hp, (float)(x - a->offset)));
  float f[3] = {0.0f, 0.0f, 0.0f}, apow = 0.0f;

  for (int i = 0; i < 3; i++) {
    if (acc != NULL) {
      f[i] = prv_bq(&a->alp[i], prv_bq(&a->ahp[i], (float)acc[i]));
      a->acc_seen = true;
    }
    a->acc[i][a->head] = (int16_t)FMAX(-32767.0f, FMIN(32767.0f, f[i]));
    apow += f[i] * f[i];
  }
  a->acc_pow += 0.05f * (apow - a->acc_pow);

  /* Motion canceller: the part of the PPG that follows the accelerometer (arm swing, step
   * impacts) is predicted from the last taps of each axis and subtracted (NLMS). It adapts only
   * while the arm moves; at rest the weights fade, so it cannot inject accelerometer noise. */
  float yhat = 0.0f, norm = 1.0f;

  for (int i = 0; i < 3; i++) {
    memmove(&a->u[i][1], &a->u[i][0], (HRS_ALG_NLMS_TAPS - 1) * sizeof(float));
    a->u[i][0] = f[i] / 100.0f;
    for (int k = 0; k < HRS_ALG_NLMS_TAPS; k++) {
      yhat += a->w[i][k] * a->u[i][k];
      norm += a->u[i][k] * a->u[i][k];
    }
  }
  const float e = v - yhat;
  const bool moving = a->acc_pow > NLMS_MG * NLMS_MG;
  const float mu = NLMS_MU * 16.0f / a->fs; /* same adaptation per second at any rate */

  for (int i = 0; i < 3; i++) {
    for (int k = 0; k < HRS_ALG_NLMS_TAPS; k++) {
      a->w[i][k] = moving ? a->w[i][k] + mu * e * a->u[i][k] / norm : 0.98f * a->w[i][k];
    }
  }
  a->ppg[a->head] = moving ? e : v - yhat;
  a->head = (uint16_t)((a->head + 1) % a->win);
  if (a->filled < a->win) {
    a->filled++;
  }

  /* skip the filters' start-up, then one estimate per hop */
  if (a->nsamples < (uint32_t)(FIRST_S * a->fs) || ++a->since < a->hop) {
    return false;
  }
  a->since = 0;
  memset(out, 0, sizeof(*out));
  return prv_estimate(a, out);
}
