import { SCREEN, viewportFor } from "../graphics/virtual-display.js";
import { Raster565, ppmFromRaster, pngFromRaster } from "./raster.js";

export function renderPPM(display) {
  return ppmFromRaster(renderRaster(display));
}
export function renderPNG(display) { return pngFromRaster(renderRaster(display)); }
export function renderRaster(display) {
  const raster = new Raster565();
  const view = viewportFor(display, display.mode);
  for (const command of display.commands) {
    const scaled = { ...command };
    for (const [key, axis] of [["x", "x"], ["x1", "x"], ["x2", "x"], ["y", "y"], ["y1", "y"], ["y2", "y"]]) if (Number.isFinite(scaled[key])) scaled[key] = Math.round((axis === "x" ? view.x : view.y) + scaled[key] * (axis === "x" ? view.scaleX : view.scaleY));
    if (Number.isFinite(scaled.r)) scaled.r = Math.round(scaled.r * Math.min(view.scaleX, view.scaleY));
    if (Array.isArray(scaled.points)) scaled.points = scaled.points.map((value, index) => Math.round((index % 2 ? view.y : view.x) + value * (index % 2 ? view.scaleY : view.scaleX)));
    raster.apply(scaled);
  }
  return raster;
}
