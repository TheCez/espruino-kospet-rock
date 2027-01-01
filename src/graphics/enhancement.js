import { SCREEN, viewportFor } from "./virtual-display.js";

export const RENDER_MODES = Object.freeze(["original", "enhanced", "adaptive"]);

export function resolveRenderMode(settings = {}, appId) {
  const requested = settings.apps?.[appId]?.renderMode || settings.defaultRenderMode || "original";
  return RENDER_MODES.includes(requested) ? requested : "original";
}

export function physicalViewport(mode, virtual = { width: 176, height: 176 }, adaptiveSafe = false) {
  if (mode === "adaptive" && adaptiveSafe) return { x: 0, y: 0, width: SCREEN.width, height: SCREEN.height, scaleX: SCREEN.width / virtual.width, scaleY: SCREEN.height / virtual.height };
  return viewportFor(virtual, "fit");
}

const scale = (value, origin, factor) => Math.round(origin + value * factor);

/** Maps vector commands without changing application-facing virtual metrics. */
export function enhanceCommands(commands, mode, virtual = { width: 176, height: 176 }, adaptiveSafe = false) {
  const view = physicalViewport(mode, virtual, adaptiveSafe);
  return commands.map(command => {
    const mapped = { ...command };
    for (const [key, axis] of [["x", "x"], ["x1", "x"], ["x2", "x"], ["y", "y"], ["y1", "y"], ["y2", "y"]]) if (Number.isFinite(mapped[key])) mapped[key] = scale(mapped[key], axis === "x" ? view.x : view.y, axis === "x" ? view.scaleX : view.scaleY);
    if (Number.isFinite(mapped.r)) mapped.r = Math.round(mapped.r * Math.min(view.scaleX, view.scaleY));
    if (Array.isArray(mapped.points)) mapped.points = mapped.points.map((value, index) => scale(value, index % 2 ? view.y : view.x, index % 2 ? view.scaleY : view.scaleX));
    mapped.renderMode = mode;
    return mapped;
  });
}
