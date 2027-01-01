export function rgb565(red, green, blue) {
  const r = Math.max(0, Math.min(255, red)) >> 3, g = Math.max(0, Math.min(255, green)) >> 2, b = Math.max(0, Math.min(255, blue)) >> 3;
  return (r << 11) | (g << 5) | b;
}
export function rgb565Bytes(color) { return [(color >>> 8) & 255, color & 255]; }
export class DirtyRect {
  constructor() { this.reset(); }
  include(x1, y1, x2 = x1, y2 = y1) { this.x1 = Math.min(this.x1, x1); this.y1 = Math.min(this.y1, y1); this.x2 = Math.max(this.x2, x2); this.y2 = Math.max(this.y2, y2); return this; }
  get empty() { return this.x2 < this.x1 || this.y2 < this.y1; }
  take() { const value = this.empty ? null : { x: this.x1, y: this.y1, width: this.x2 - this.x1 + 1, height: this.y2 - this.y1 + 1 }; this.reset(); return value; }
  reset() { this.x1 = Infinity; this.y1 = Infinity; this.x2 = -Infinity; this.y2 = -Infinity; }
}
