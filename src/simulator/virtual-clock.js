/** Deterministic scheduler for the constrained app VM. */
export class VirtualClock {
  constructor(now = 0) { this.now = now; this.nextId = 1; this.jobs = new Map(); }
  schedule(callback, delay = 0, repeat = 0) {
    const id = this.nextId++;
    this.jobs.set(id, { callback, at: this.now + Math.max(0, Number(delay) || 0), repeat: Math.max(0, Number(repeat) || 0) });
    return id;
  }
  clear(id) { this.jobs.delete(id); }
  advance(milliseconds, maxCallbacks = 64) {
    const until = this.now + Math.max(0, Number(milliseconds) || 0); let ran = 0;
    while (ran < maxCallbacks) {
      const next = [...this.jobs.entries()].filter(([, job]) => job.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, job] = next; this.now = job.at;
      if (job.repeat) job.at += job.repeat; else this.jobs.delete(id);
      job.callback(); ran++;
    }
    this.now = until;
    return ran;
  }
  clearAll() { this.jobs.clear(); }
  get size() { return this.jobs.size; }
}
