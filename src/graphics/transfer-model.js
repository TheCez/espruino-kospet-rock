export const C16_SPI_HZ = 32_000_000;

/** Deterministic wire-time model; it deliberately excludes controller/DMA latency. */
export function estimateTransfer({ width = 240, height = 280, dirty = { x: 0, y: 0, width, height }, format = "rgb565", spiHz = C16_SPI_HZ } = {}) {
  const pixels = Math.max(0, dirty.width) * Math.max(0, dirty.height);
  const bytesPerPixel = format === "rgb444" ? 1.5 : 2;
  const commandBytes = 11; // CASET/RASET/RAMWR plus payload parameters
  const bytes = Math.ceil(pixels * bytesPerPixel) + commandBytes;
  return { pixels, bytes, wireMs: bytes * 8 * 1000 / spiHz, framebufferBytes: format === "rgb444" ? Math.ceil(width * height / 2) : width * height * 2 };
}
