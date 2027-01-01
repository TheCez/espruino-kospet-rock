export const SCREEN = Object.freeze({ width: 240, height: 280 });

export function viewportFor(virtual, mode = "fit") {
  if (mode === "native") return { x: 0, y: 0, width: SCREEN.width, height: SCREEN.height, scaleX: 1, scaleY: 1 };
  const scale = mode === "fill"
    ? Math.max(SCREEN.width / virtual.width, SCREEN.height / virtual.height)
    : Math.min(SCREEN.width / virtual.width, SCREEN.height / virtual.height);
  const width = virtual.width * scale;
  const height = virtual.height * scale;
  const exactPixel = value => Math.abs(value - Math.round(value)) < 1e-9 ? Math.round(value) : value;
  return { x: exactPixel((SCREEN.width - width) / 2), y: exactPixel((SCREEN.height - height) / 2), width: exactPixel(width), height: exactPixel(height), scaleX: scale, scaleY: scale };
}

export function physicalToVirtual(point, virtual, mode = "fit") {
  const view = viewportFor(virtual, mode);
  if (point.x < view.x || point.x >= view.x + view.width || point.y < view.y || point.y >= view.y + view.height) return null;
  return { x: Math.floor((point.x - view.x) / view.scaleX), y: Math.floor((point.y - view.y) / view.scaleY) };
}

export class VirtualDisplay {
  constructor(width = 176, height = 176, mode = "fit") {
    this.width = width;
    this.height = height;
    this.mode = mode;
    this.commands = [];
    this.reset();
    this.theme = { fg: 0xffff, bg: 0, fg2: 0x07ff, bg2: 0, fgH: 0xffff, bgH: 0x001f, dark: true };
  }
  getWidth() { return this.width; }
  getHeight() { return this.height; }
  getBPP() { return 16; }
  clear(color = 0) { this.commands.push({ op: "clear", color }); return this; }
  reset() { this.color = 0xffff; this.bgColor = 0; this.font = "6x8"; this.clip = { x1: 0, y1: 0, x2: this.width - 1, y2: this.height - 1 }; return this; }
  setColor(color, green, blue) { this.color = green === undefined ? color : ((Math.round(color * 31) << 11) | (Math.round(green * 63) << 5) | Math.round(blue * 31)); return this; }
  setBgColor(color) { this.bgColor = color; return this; }
  getColor() { return this.color ?? 0xffff; }
  getBgColor() { return this.bgColor ?? 0; }
  setTheme(theme) { this.theme = { ...this.theme, ...theme }; return this; }
  getFonts() { return ["4x6", "6x8", "Vector"]; }
  toColor(value) { if (typeof value === "number") return value; if (typeof value === "string" && /^#?[0-9a-f]{6}$/i.test(value)) { const hex = value.replace("#", ""); return ((parseInt(hex.slice(0, 2), 16) >> 3) << 11) | ((parseInt(hex.slice(2, 4), 16) >> 2) << 5) | (parseInt(hex.slice(4, 6), 16) >> 3); } return 0; }
  setFont(font, size) { this.font = font; this.fontSize = size; return this; }
  setFontCustom(bitmap, firstChar, width, height) { this.font = "Custom"; this.fontCustom = { bitmap, firstChar, width, height }; return this; }
  setFontPBF(file, scale = 1) { this.font = "PBF"; this.fontPBF = { file, scale }; return this; }
  setFontAlign(x = -1, y = -1, rotation = 0) { this.fontAlign = { x, y, rotation }; return this; }
  setClipRect(x1, y1, x2, y2) { this.clip = { x1, y1, x2, y2 }; return this; }
  stringWidth(text) { return String(text).length * (this.fontSize ? 6 * this.fontSize : 6); }
  fillRect(x1, y1, x2, y2) { this.commands.push({ op: "fillRect", x1, y1, x2, y2, color: this.color ?? 0xffff }); return this; }
  drawString(text, x, y, solidBackground = false) { this.commands.push({ op: "text", text: String(text), x, y, color: this.color ?? 0xffff, bgColor: this.bgColor ?? 0, solidBackground, font: this.font, fontSize: this.fontSize, fontCustom: this.fontCustom, fontPBF: this.fontPBF, fontAlign: this.fontAlign, clip: { ...this.clip } }); return this; }
  drawRect(x1, y1, x2, y2) { this.commands.push({ op: "drawRect", x1, y1, x2, y2, color: this.color ?? 0xffff }); return this; }
  drawLine(x1, y1, x2, y2) { this.commands.push({ op: "line", x1, y1, x2, y2, color: this.color ?? 0xffff }); return this; }
  drawCircle(x, y, r) { this.commands.push({ op: "circle", x, y, r, color: this.color ?? 0xffff }); return this; }
  fillCircle(x, y, r) { this.commands.push({ op: "fillCircle", x, y, r, color: this.color ?? 0xffff }); return this; }
  drawPoly(points) { this.commands.push({ op: "poly", points, color: this.color ?? 0xffff }); return this; }
  fillPoly(points) { this.commands.push({ op: "fillPoly", points, color: this.color ?? 0xffff }); return this; }
  // Upstream Graphics provides this where antialiasing is enabled. The host
  // model records it separately so screenshot/conformance work never mistakes
  // an AA request for a normal polygon.
  fillPolyAA(points) { this.commands.push({ op: "fillPolyAA", points, color: this.color ?? 0xffff }); return this; }
  drawImage(image, x, y, options = {}) { this.commands.push({ op: "image", image, x, y, options, color: this.color ?? 0xffff }); return this; }
  imageMetrics(image) {
    if (image && typeof image === "object" && Number.isFinite(image.width) && Number.isFinite(image.height)) return { width: image.width, height: image.height, bpp: image.bpp || 1 };
    // Encoded Espruino images carry a compact binary header. Its exact image
    // type is not recoverable from every compressed string here, so retain a
    // non-zero conservative metric for scroll/layout code and record use.
    this.commands.push({ op: "imageMetrics", encoded: typeof image === "string" });
    return { width: this.width, height: this.height, bpp: 1, estimated: true };
  }
  asImage(type = "object") { return type === "string" ? "" : { width: this.width, height: this.height, bpp: this.bpp || 16, buffer: this.buffer || "" }; }
  clearRect(x1, y1, x2, y2) { const color = this.bgColor ?? 0; this.commands.push({ op: "fillRect", x1, y1, x2, y2, color }); return this; }
  scroll(x, y) { this.commands.push({ op: "scroll", x, y }); return this; }
  setRotation(rotation, reflect) { this.rotation = { rotation, reflect }; return this; }
  transformVertices(vertices) { return vertices; }
  flip() { return this.commands.length; }
}
