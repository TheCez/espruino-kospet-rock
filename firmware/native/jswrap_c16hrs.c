/* JavaScript interface of the HRS3603 heart-rate front end (c16_hrs3603.c), used by C16HRM.js */
#include "jswrap_c16hrs.h"
#include "jsvariterator.h"
#include "c16_hrs3603.h"

/*JSON{
    "type" : "staticmethod",
    "class" : "Bangle",
    "name" : "c16hrs",
    "generate" : "jswrap_c16hrs",
    "params" : [
      ["on","bool","Start (true) or stop (false) sampling the HRS3603"],
      ["away","bool","When stopping: the watch is off the wrist"]
    ],
    "return" : ["bool","Whether sampling runs"]
}
C16 (Kospet Rock): sample the HRS3603 at 16 Hz. The caller must have identified and set up the sensor first.
*/
bool jswrap_c16hrs(bool on, bool away) {
  if (on) c16hrs_start();
  else if (away) c16hrs_rest();
  else c16hrs_stop();
  return c16hrsState.mode != 0;
}

/*JSON{
    "type" : "staticmethod",
    "class" : "Bangle",
    "name" : "c16hrsRead",
    "generate" : "jswrap_c16hrsRead",
    "return" : ["JsVar","An object with `raw` (samples since the last call, 0 = invalid) and the sensor state"]
}
C16 (Kospet Rock): run the heart-rate estimator on the samples since the last call. Call it about once a second.
*/
JsVar *jswrap_c16hrsRead(void) {
  int32_t raw[64];
  int n = c16hrs_process(raw, 64);
  C16HrsState *s = &c16hrsState;
  JsVar *o = jsvNewObject();
  if (!o) return 0;
  JsVar *arr = jsvNewTypedArray(ARRAYBUFFERVIEW_INT32, n);
  if (arr) {
    JsvArrayBufferIterator it;
    jsvArrayBufferIteratorNew(&it, arr, 0);
    for (int i=0;i<n;i++) {
      jsvArrayBufferIteratorSetIntegerValue(&it, raw[i]);
      jsvArrayBufferIteratorNext(&it);
    }
    jsvArrayBufferIteratorFree(&it);
  }
  jsvObjectSetChildAndUnLock(o, "raw", arr);
  jsvObjectSetBoolChild(o, "fresh", s->fresh);
  jsvObjectSetIntChild(o, "bpm", s->bpm);
  jsvObjectSetIntChild(o, "confidence", s->confidence);
  jsvObjectSetFloatChild(o, "rate", s->fs);
  jsvObjectSetBoolChild(o, "worn", s->worn);
  jsvObjectSetIntChild(o, "off", s->off);
  jsvObjectSetBoolChild(o, "away", s->away);
  jsvObjectSetBoolChild(o, "moved", s->moved);
  jsvObjectSetIntChild(o, "mode", s->mode);
  jsvObjectSetIntChild(o, "dc", s->dc);
  jsvObjectSetIntChild(o, "p0", (JsVarInt)s->p0);
  jsvObjectSetIntChild(o, "contact", (JsVarInt)s->ir);
  return o;
}
