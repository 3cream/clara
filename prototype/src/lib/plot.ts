import { compile } from "mathjs";
import type { PlotGraph } from "../../shared/events";

export interface Series { label: string; segments: [number, number][][] }
export interface PlotData { series: Series[]; xMin: number; xMax: number; yMin: number; yMax: number; error?: string }

const SAMPLES = 300;

// Samples each expression safely with math.js (no JavaScript eval) and picks a sensible y-range.
export function samplePlot(g: PlotGraph): PlotData {
  const xMin = Math.min(g.x_min, g.x_max);
  const xMax = Math.max(g.x_min, g.x_max) === xMin ? xMin + 10 : Math.max(g.x_min, g.x_max);
  const ys: number[] = [];
  const series: Series[] = [];
  let error: string | undefined;
  for (const f of g.functions) {
    try {
      const code = compile(f.expression);
      const pts: [number, number][] = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const x = xMin + ((xMax - xMin) * i) / SAMPLES;
        const y = Number(code.evaluate({ x }));
        pts.push([x, y]);
        if (Number.isFinite(y)) ys.push(y);
      }
      series.push({ label: f.label, segments: [pts] });
    } catch {
      error = `Couldn't graph "${f.expression}"`;
    }
  }
  for (const p of g.points ?? []) ys.push(p.y);
  ys.sort((a, b) => a - b);
  // Ignore extreme values near asymptotes so the interesting part stays visible.
  let yMin = ys.length ? ys[Math.floor(ys.length * 0.02)] : -10;
  let yMax = ys.length ? ys[Math.ceil(ys.length * 0.98) - 1] : 10;
  yMin = Math.min(yMin, 0);
  yMax = Math.max(yMax, 0);
  if (yMax - yMin < 1e-9) { yMin -= 5; yMax += 5; }
  const pad = (yMax - yMin) * 0.1;
  yMin -= pad;
  yMax += pad;
  // Break lines where they leave the view or jump, so asymptotes don't draw vertical lines.
  for (const s of series) {
    const segs: [number, number][][] = [];
    let cur: [number, number][] = [];
    for (const [x, y] of s.segments[0]) {
      const ok = Number.isFinite(y) && y > yMin - (yMax - yMin) && y < yMax + (yMax - yMin);
      const prev = cur[cur.length - 1];
      if (!ok || (prev && Math.abs(y - prev[1]) > (yMax - yMin) * 0.8)) {
        if (cur.length > 1) segs.push(cur);
        cur = ok ? [[x, y]] : [];
      } else cur.push([x, y]);
    }
    if (cur.length > 1) segs.push(cur);
    s.segments = segs;
  }
  return { series, xMin, xMax, yMin, yMax, error };
}

export function niceTicks(min: number, max: number, target = 8): number[] {
  const raw = (max - min) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}
