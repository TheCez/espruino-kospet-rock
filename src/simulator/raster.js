import { SCREEN } from "../graphics/virtual-display.js";
import { deflateSync } from "node:zlib";

/** Decode upstream Graphics.asImage({type:"string"}) / drawImage binary format. */
export function decodeEspruinoImage(value, fg = 0xffff, bg = 0, frame = 0, defaultPalette) {
  const bytes = typeof value === "string" ? Uint8Array.from(value, char => char.charCodeAt(0)) : value instanceof Uint8Array ? value : null;
  if (!bytes || bytes.length < 3) return null;
  const width = bytes[0], height = bytes[1], flags = bytes[2]; let bpp = flags & 63, offset = 3, transparent;
  if (flags & 128) transparent = bytes[offset++];
  let palette;
  if (flags & 64) { const count = 1 << bpp; palette = []; for (let i = 0; i < count; i++) palette.push(bytes[offset++] | (bytes[offset++] << 8)); }
  else if (defaultPalette) palette = defaultPalette;
  else if (bpp === 1) palette = [bg, fg];
  const pixels = new Uint16Array(width * height); let bit = frame * Math.ceil(width * height * bpp / 8) * 8;
  // MSB-first bitstream; pixels may straddle bytes (3bpp, 12bpp...). 16bpp is big-endian like upstream.
  const read = at => { let v = 0; for (let b = 0; b < bpp; b++, at++) v = (v << 1) | ((bytes[offset + (at >> 3)] >> (7 - (at & 7))) & 1); return v; };
  for (let i = 0; i < pixels.length; i++) { const index = read(bit); pixels[i] = palette ? palette[index] : index; bit += bpp; }
  return { width, height, buffer: pixels, transparent: transparent === undefined ? undefined : (palette ? palette[transparent] : transparent) };
}

export function bilinear565(samples, fx, fy) {
  const weights = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]; let alpha = 0, r = 0, g = 0, b = 0;
  samples.forEach((color, index) => { if (color === undefined) return; const w = weights[index]; alpha += w; r += ((color >> 11) & 31) * w; g += ((color >> 5) & 63) * w; b += (color & 31) * w; });
  return alpha ? { color: (Math.round(r / alpha) << 11) | (Math.round(g / alpha) << 5) | Math.round(b / alpha), alpha } : null;
}

/** Blend a premultiplied-alpha sample onto an RGB565 destination. */
export function blend565(source, destination, alpha) {
  const mix = (shift, mask) => Math.round((((source >> shift) & mask) * alpha) + (((destination >> shift) & mask) * (1 - alpha)));
  return (mix(11, 31) << 11) | (mix(5, 63) << 5) | mix(0, 31);
}

const byteAt = (data, index) => typeof data === "string" ? data.charCodeAt(index) : data[index];
const fontWidth = (font, code) => typeof font.width === "string" ? byteAt(font.width, code - font.firstChar) : font.width;

function pbfGlyph(file, code) {
  const version = byteAt(file, 0); if (version === undefined) return null;
  const hashOffset = version >= 3 ? byteAt(file, 8) : version >= 2 ? 8 : 6;
  const hashSize = version >= 2 ? byteAt(file, 6) : 255;
  const codeSize = version >= 2 ? byteAt(file, 7) : 2;
  const features = version >= 3 ? byteAt(file, 9) : 0;
  const entrySize = features & 1 ? 4 : 6;
  const offsetStart = hashOffset + hashSize * 4;
  const hash = code % hashSize; const at = hashOffset + hash * 4; const count = byteAt(file, at + 1); let offset = byteAt(file, at + 2) | (byteAt(file, at + 3) << 8);
  if (features & 128) offset += byteAt(file, at) << 16;
  for (let i = 0; i < count; i++, offset += entrySize) { const cp = codeSize === 2 ? byteAt(file, offsetStart + offset) | (byteAt(file, offsetStart + offset + 1) << 8) : byteAt(file, offsetStart + offset) | (byteAt(file, offsetStart + offset + 1) << 8) | (byteAt(file, offsetStart + offset + 2) << 16) | (byteAt(file, offsetStart + offset + 3) << 24); if (cp !== code) continue; const dataAt = entrySize === 4 ? byteAt(file, offsetStart + offset + 2) | (byteAt(file, offsetStart + offset + 3) << 8) : byteAt(file, offsetStart + offset + codeSize) | (byteAt(file, offsetStart + offset + codeSize + 1) << 8) | (byteAt(file, offsetStart + offset + codeSize + 2) << 16) | (byteAt(file, offsetStart + offset + codeSize + 3) << 24); const glyphAt = offsetStart + entrySize * (byteAt(file, 2) | (byteAt(file, 3) << 8)) + dataAt; const advance = byteAt(file, glyphAt + 4); return { width: byteAt(file, glyphAt), height: byteAt(file, glyphAt + 1), x: (byteAt(file, glyphAt + 2) << 24) >> 24, y: (byteAt(file, glyphAt + 3) << 24) >> 24, advance: advance & 127, bpp: advance & 128 ? 2 : 1, dataAt: glyphAt + 5 }; }
  return null;
}

export class Raster565 {
  constructor(width = SCREEN.width, height = SCREEN.height) { this.width = width; this.height = height; this.pixels = new Uint16Array(width * height); this.clip = { x1: 0, y1: 0, x2: width - 1, y2: height - 1 }; }
  put(x, y, color) { x |= 0; y |= 0; if (x >= this.clip.x1 && y >= this.clip.y1 && x <= this.clip.x2 && y <= this.clip.y2) this.pixels[y * this.width + x] = color & 0xffff; }
  line(x0, y0, x1, y1, color) { let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1, e = dx + dy; while (true) { this.put(x0, y0, color); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } } }
  rect(x1, y1, x2, y2, color, fill) { for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) if (fill || x === x1 || x === x2 || y === y1 || y === y2) this.put(x, y, color); }
  circle(cx, cy, radius, color, fill) { for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) { const d = x * x + y * y; if (fill ? d <= radius * radius : Math.abs(d - radius * radius) <= radius) this.put(cx + x, cy + y, color); } }
  polygon(points, color, fill) { const pairs = []; for (let i = 0; i < points.length; i += 2) pairs.push([points[i], points[i + 1]]); if (!fill) { pairs.forEach((point, i) => this.line(point[0], point[1], pairs[(i + 1) % pairs.length][0], pairs[(i + 1) % pairs.length][1], color)); return; } const ys = pairs.map(point => point[1]), min = Math.ceil(Math.min(...ys)), max = Math.floor(Math.max(...ys)); for (let y = min; y <= max; y++) { const xs = []; for (let i = 0; i < pairs.length; i++) { const a = pairs[i], b = pairs[(i + 1) % pairs.length]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); } xs.sort((a, b) => a - b); for (let i = 0; i < xs.length; i += 2) for (let x = Math.ceil(xs[i]); x <= Math.floor(xs[i + 1]); x++) this.put(x, y, color); } }
  image(image, x, y, options = {}) { image = typeof image === "string" || image instanceof Uint8Array ? decodeEspruinoImage(image, 0xffff, 0, options.frame || 0) : image; const validBuffer = image && (typeof image.buffer === "string" || Array.isArray(image.buffer) || ArrayBuffer.isView(image.buffer)); if (!image || typeof image !== "object" || !Number.isFinite(image.width) || !Number.isFinite(image.height) || !validBuffer || !Number.isFinite(x) || !Number.isFinite(y)) return; const scale = options.scale || 1, bilinear = options.interpolate === "bilinear", rotate = options.rotate || 0, cos = Math.cos(rotate), sin = Math.sin(rotate); const sample = (sx, sy) => { const index = Math.max(0, Math.min(image.height - 1, sy)) * image.width + Math.max(0, Math.min(image.width - 1, sx)); const raw = image.buffer[index]; const color = image.palette ? image.palette[raw] : raw; return color === image.transparent ? undefined : color; }; const draw = (dx, dy, value) => { const px = !rotate ? Math.round(x + dx) : Math.round(x + (dx - image.width * scale / 2) * cos - (dy - image.height * scale / 2) * sin), py = !rotate ? Math.round(y + dy) : Math.round(y + (dx - image.width * scale / 2) * sin + (dy - image.height * scale / 2) * cos); if (px < this.clip.x1 || py < this.clip.y1 || px > this.clip.x2 || py > this.clip.y2) return; const old = this.pixels[py * this.width + px]; this.put(px, py, value.alpha === 1 ? value.color : blend565(value.color, old, value.alpha)); }; for (let dy = 0; dy < Math.round(image.height * scale); dy++) for (let dx = 0; dx < Math.round(image.width * scale); dx++) { const sx = dx / scale, sy = dy / scale; const value = bilinear ? bilinear565([sample(Math.floor(sx), Math.floor(sy)), sample(Math.ceil(sx), Math.floor(sy)), sample(Math.floor(sx), Math.ceil(sy)), sample(Math.ceil(sx), Math.ceil(sy))], sx % 1, sy % 1) : (() => { const color = sample(Math.floor(sx), Math.floor(sy)); return color === undefined ? null : { color, alpha: 1 }; })(); if (value) draw(dx, dy, value); } }
  text(command) { const { text, color, bgColor, fontCustom, fontPBF } = command; const scale = fontCustom ? ((fontCustom.height >> 8) & 255) || 1 : fontPBF?.scale || 1; const height = fontCustom ? (fontCustom.height & 255) : fontPBF ? byteAt(fontPBF.file, 1) : 0; let x = command.x, y = command.y; const widthOf = code => fontCustom ? fontWidth(fontCustom, code) * scale : fontPBF ? (pbfGlyph(fontPBF.file, code)?.advance || 0) * scale : 0; const total = [...text].reduce((sum, char) => sum + widthOf(char.codePointAt(0)), 0); if (command.fontAlign?.x === 0) x -= Math.floor(total / 2); if (command.fontAlign?.x === 1) x -= total; if (command.fontAlign?.y === 0) y -= Math.floor(height * scale / 2); if (command.fontAlign?.y === 1) y -= height * scale; const put = (px, py, value) => { const old = this.clip; this.clip = command.clip || old; this.put(px, py, value); this.clip = old; }; for (const char of text) { if (char === "\n") { y += height * scale; continue; } const code = char.codePointAt(0); const glyph = fontPBF ? pbfGlyph(fontPBF.file, code) : null; const width = glyph ? glyph.width : fontCustom ? fontWidth(fontCustom, code) : 0; const bpp = glyph ? glyph.bpp : (fontCustom?.height >> 16) || 1; const range = (1 << bpp) - 1; let base = glyph ? glyph.dataAt * 8 : 0; if (fontCustom) { for (let previous = fontCustom.firstChar; previous < code; previous++) base += fontWidth(fontCustom, previous) * height * bpp; } for (let cx = 0; cx < width; cx++) for (let cy = 0; cy < (glyph ? glyph.height : height); cy++) { const bit = glyph ? base + (cy * width + cx) * bpp : base + (cx * height + cy) * bpp; /* PBF: row-major LSB-first (pbf_font.c); custom: column-major MSB-first */ const sample = glyph ? (byteAt(fontPBF.file, bit >> 3) >> (bit & 7)) & range : (byteAt(fontCustom.bitmap, bit >> 3) >> (8 - bpp - (bit & 7))) & range; if (sample || command.solidBackground) { const pixel = sample ? blend565(color, bgColor, sample / range) : bgColor; for (let sx = 0; sx < scale; sx++) for (let sy = 0; sy < scale; sy++) put(x + (glyph?.x || 0) * scale + cx * scale + sx, y + (glyph?.y || 0) * scale + cy * scale + sy, pixel); } } x += glyph ? glyph.advance * scale : width * scale; }
  }
  apply(command) { const c = command.color ?? 0xffff; switch (command.op) { case "clear": this.pixels.fill(c); break; case "fillRect": this.rect(command.x1, command.y1, command.x2, command.y2, c, true); break; case "drawRect": this.rect(command.x1, command.y1, command.x2, command.y2, c, false); break; case "line": this.line(command.x1, command.y1, command.x2, command.y2, c); break; case "circle": this.circle(command.x, command.y, command.r, c, false); break; case "fillCircle": this.circle(command.x, command.y, command.r, c, true); break; case "poly": this.polygon(command.points, c, false); break; case "fillPoly": case "fillPolyAA": this.polygon(command.points, c, true); break; case "image": this.image(command.image, command.x, command.y, command.options); break; case "text": this.text(command); break; } }
  applyAll(commands) { commands.forEach(command => this.apply(command)); return this; }
}

export function ppmFromRaster(raster) { const bytes = new Uint8Array(raster.width * raster.height * 3); raster.pixels.forEach((color, i) => { bytes[i * 3] = ((color >> 11) & 31) * 255 / 31; bytes[i * 3 + 1] = ((color >> 5) & 63) * 255 / 63; bytes[i * 3 + 2] = (color & 31) * 255 / 31; }); return Buffer.concat([Buffer.from(`P6\n${raster.width} ${raster.height}\n255\n`), Buffer.from(bytes)]); }
const crc32 = data => { let crc = ~0; for (const byte of data) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); } return (~crc) >>> 0; };
const chunk = (name, data) => { const type = Buffer.from(name), body = Buffer.from(data), length = Buffer.alloc(4), crc = Buffer.alloc(4); length.writeUInt32BE(body.length); crc.writeUInt32BE(crc32(Buffer.concat([type, body]))); return Buffer.concat([length, type, body, crc]); };
export function pngFromRaster(raster) { const rows = Buffer.alloc((raster.width * 3 + 1) * raster.height); for (let y = 0; y < raster.height; y++) { const offset = y * (raster.width * 3 + 1); rows[offset] = 0; for (let x = 0; x < raster.width; x++) { const color = raster.pixels[y * raster.width + x], at = offset + 1 + x * 3; rows[at] = ((color >> 11) & 31) * 255 / 31; rows[at + 1] = ((color >> 5) & 63) * 255 / 63; rows[at + 2] = (color & 31) * 255 / 31; } } const header = Buffer.alloc(13); header.writeUInt32BE(raster.width); header.writeUInt32BE(raster.height, 4); header[8] = 8; header[9] = 2; return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]); }
