/** Queueing haptic controller with an injected active-low hardware driver. */
export class HapticController {
  constructor({ driver = () => {}, scheduler = globalThis } = {}) { this.driver = driver; this.scheduler = scheduler; this.enabled = true; this.queue = []; this.active = undefined; this.timer = undefined; }
  buzz(duration = 200, strength = 1) { return this.pattern([duration], strength); }
  pattern(pattern, strength = 1) {
    const sequence = (Array.isArray(pattern) ? pattern : [pattern]).map(value => Math.max(1, Math.min(5000, Number(value) || 1)));
    if (!this.enabled) return Promise.resolve({ played: false, reason: "disabled" });
    return new Promise(resolve => { this.queue.push({ sequence, strength: Math.max(0, Math.min(1, Number(strength) || 0)), resolve }); this.#start(); });
  }
  notification() { return this.pattern([80, 70, 80]); } alarm() { return this.pattern([250, 100, 250, 100, 250]); } touch() { return this.pattern([25]); }
  setEnabled(enabled) { this.enabled = Boolean(enabled); if (!this.enabled) this.cancel(); return this.enabled; }
  cancel() { if (this.timer !== undefined) this.scheduler.clearTimeout(this.timer); this.timer = undefined; this.driver(false); const cancelled = [this.active, ...this.queue].filter(Boolean); this.active = undefined; this.queue = []; cancelled.forEach(item => item.resolve({ played: false, reason: "cancelled" })); }
  #start() {
    if (this.active || !this.queue.length || !this.enabled) return;
    this.active = this.queue.shift(); this.index = 0; this.#next();
  }
  #next() {
    if (!this.active) return;
    if (this.index >= this.active.sequence.length) { const done = this.active; this.active = undefined; this.driver(false); done.resolve({ played: true }); this.#start(); return; }
    this.driver((this.index & 1) === 0); const delay = this.active.sequence[this.index++]; this.timer = this.scheduler.setTimeout(() => { this.timer = undefined; this.#next(); }, delay);
  }
}
