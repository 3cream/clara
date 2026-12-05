import katex from "katex";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PlotGraph, ShowSteps } from "../../shared/events";
import { niceTicks, samplePlot } from "../lib/plot";

export type BoardItem = { id: number; kind: "steps"; data: ShowSteps } | { id: number; kind: "graph"; data: PlotGraph };

function TeX({ math, display = false }: { math: string; display?: boolean }) {
  const html = useMemo(() => katex.renderToString(math, { throwOnError: false, displayMode: display, strict: "ignore" }), [math, display]);
  return <span className="tex" dangerouslySetInnerHTML={{ __html: html }} />;
}

const STEP_MS = 1800;

function StepsCard({ data }: { data: ShowSteps }) {
  const [shown, setShown] = useState(1);
  const total = data.steps.length;
  useEffect(() => {
    if (shown >= total + 1) return;
    const t = window.setTimeout(() => setShown((s) => s + 1), STEP_MS);
    return () => window.clearTimeout(t);
  }, [shown, total]);
  return (
    <div className="card steps-card">
      <div className="card-title">{data.title}</div>
      <div className="steps-problem"><TeX math={data.problem} display /></div>
      <ol className="steps">
        {data.steps.slice(0, shown).map((s, i) => (
          <li key={i} className="step">
            <span className="step-num">{i + 1}</span>
            <div className="step-body">
              <TeX math={s.math} display />
              <div className="step-why">{s.explanation}</div>
            </div>
          </li>
        ))}
      </ol>
      {shown > total && data.answer && (
        <div className="steps-answer">
          <span className="answer-label">Answer</span> <TeX math={data.answer} />
        </div>
      )}
      {shown <= total && (
        <button className="link-btn" onClick={() => setShown(total + 1)}>Show all steps</button>
      )}
    </div>
  );
}

const COLORS = ["#7c9cff", "#ff8fa3", "#4fd1a5", "#ffc861"];
const W = 520, H = 360, PAD = 36;

function GraphCard({ data }: { data: PlotGraph }) {
  const plot = useMemo(() => samplePlot(data), [data]);
  const sx = (x: number) => PAD + ((x - plot.xMin) / (plot.xMax - plot.xMin)) * (W - 2 * PAD);
  const sy = (y: number) => H - PAD - ((y - plot.yMin) / (plot.yMax - plot.yMin)) * (H - 2 * PAD);
  const xt = niceTicks(plot.xMin, plot.xMax);
  const yt = niceTicks(plot.yMin, plot.yMax, 6);
  const x0 = Math.min(Math.max(sx(0), PAD), W - PAD);
  const y0 = Math.min(Math.max(sy(0), PAD), H - PAD);
  return (
    <div className="card graph-card">
      <div className="card-title">{data.title}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="graph" role="img" aria-label={data.title}>
        <defs>
          <clipPath id="plot-area"><rect x={PAD} y={PAD} width={W - 2 * PAD} height={H - 2 * PAD} /></clipPath>
        </defs>
        {xt.map((v) => <line key={`gx${v}`} x1={sx(v)} x2={sx(v)} y1={PAD} y2={H - PAD} className="grid" />)}
        {yt.map((v) => <line key={`gy${v}`} y1={sy(v)} y2={sy(v)} x1={PAD} x2={W - PAD} className="grid" />)}
        <line x1={PAD} x2={W - PAD} y1={y0} y2={y0} className="axis" />
        <line y1={PAD} y2={H - PAD} x1={x0} x2={x0} className="axis" />
        {xt.filter((v) => v !== 0).map((v) => <text key={`tx${v}`} x={sx(v)} y={y0 + 14} className="tick" textAnchor="middle">{v}</text>)}
        {yt.filter((v) => v !== 0).map((v) => <text key={`ty${v}`} x={x0 - 6} y={sy(v) + 4} className="tick" textAnchor="end">{v}</text>)}
        <g clipPath="url(#plot-area)">
          {plot.series.map((s, i) =>
            s.segments.map((seg, j) => (
              <polyline key={`${i}-${j}`} className="curve" stroke={COLORS[i % COLORS.length]}
                points={seg.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(" ")} />
            )),
          )}
          {(data.points ?? []).map((p, i) => (
            <g key={`p${i}`}>
              <circle cx={sx(p.x)} cy={sy(p.y)} r={5} className="pt" />
              <text x={sx(p.x) + 8} y={sy(p.y) - 8} className="pt-label">{p.label}</text>
            </g>
          ))}
        </g>
      </svg>
      <div className="legend">
        {plot.series.map((s, i) => (
          <span key={i}><i style={{ background: COLORS[i % COLORS.length] }} />{s.label}</span>
        ))}
      </div>
      {plot.error && <div className="card-error">{plot.error}</div>}
    </div>
  );
}

export function Board({ items }: { items: BoardItem[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [items.length]);
  return (
    <section className="board" aria-label="Shared board">
      <div className="board-head">Board</div>
      {items.length === 0 ? (
        <div className="board-empty">
          <div className="board-empty-icon">∑</div>
          Worked examples and graphs will show up here while you talk.
        </div>
      ) : (
        <div className="board-items">
          {items.map((it) => (it.kind === "steps" ? <StepsCard key={it.id} data={it.data} /> : <GraphCard key={it.id} data={it.data} />))}
          <div ref={end} />
        </div>
      )}
    </section>
  );
}
