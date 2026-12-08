'use client';

// The charts on the comparison page, from docs/guide/compare-models.json (scripts/content.mjs puts the runs in where
// the page says <!-- charts: compare-models.json -->). Three line charts, time, tokens and API equivalent cost, each
// per 1 minute of video. A line joins one agent and model across its efforts. Picking a model in the list follows
// its line on all three charts; picking a point shows that video's numbers and a link to watch it, or the file's
// name while it is not online yet. Every figure is shown as the data file gives it.

import { useEffect, useRef, useState } from 'react';

type Run = {
  id: string;
  agent: string;
  model: string;
  effort: string;
  version: string;
  date: string;
  topic: string;
  style: string;
  videoSeconds: number;
  makingMinutes: number;
  apiCostUsd: number;
  tokensM: number;
  perVideoMinute: { makingMinutes: number; apiCostUsd: number; tokensM: number };
  video: string | null;
  file: string;
};

const EFFORTS = ['low', 'default', 'medium', 'high', 'max'];
const column = (effort: string) => EFFORTS.indexOf(effort === 'high (its default)' ? 'high' : effort);
const AGENTS = ['Claude Code', 'Codex', 'Antigravity', 'OpenCode', 'Cursor'];
const tone = (agent: string) => `var(--osb-agent-${AGENTS.indexOf(agent) + 1})`;
const previous = (r: Run) => r.version === 'previous version';
const length = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const short = (effort: string) => effort.replace(' (its default)', '');

type Metric = {
  key: string;
  title: string;
  sub: string;
  axis: string;
  max: number;
  step: number;
  value: (r: Run) => number;
  tick: (n: number) => string;
  text: (n: number) => string;
};

const METRICS: Metric[] = [
  {
    key: 'time', title: 'Time to make 1 minute of video',
    sub: "Minutes of making, divided by the video's length, so short and long videos compare.",
    axis: 'Minutes', max: 25, step: 5, value: (r) => r.perVideoMinute.makingMinutes,
    tick: (n) => String(n), text: (n) => `${n.toFixed(1)} min`,
  },
  {
    key: 'tokens', title: 'Tokens used for 1 minute of video',
    sub: "Every token the agent read and wrote, cached ones too, divided by the video's length. Most are cached re-reads of its own work, which cost little.",
    axis: 'Million tokens', max: 16, step: 4, value: (r) => r.perVideoMinute.tokensM,
    tick: (n) => `${n}M`, text: (n) => `${n.toFixed(1)}M`,
  },
  {
    key: 'cost', title: 'API equivalent cost for 1 minute of video',
    sub: "An estimate at public API prices, divided by the video's length (on a subscription you already pay for, you are not charged this).",
    axis: 'US dollars', max: 4, step: 1, value: (r) => r.perVideoMinute.apiCostUsd,
    tick: (n) => `$${n.toFixed(2)}`, text: (n) => `$${n.toFixed(2)}`,
  },
];

type Series = { key: string; agent: string; model: string; previous: boolean; runs: Run[] };

function seriesOf(runs: Run[]): Series[] {
  const all: Series[] = [];
  for (const r of runs) {
    const key = `${r.agent}|${r.model}`;
    let s = all.find((x) => x.key === key);
    if (!s) all.push((s = { key, agent: r.agent, model: r.model, previous: previous(r), runs: [] }));
    s.runs.push(r);
  }
  for (const s of all) s.runs.sort((a, b) => column(a.effort) - column(b.effort));
  return all;
}

type Label = { x: number; y: number; text: string; color: string; anchor: 'start' | 'end'; above: boolean };

// Moves a label up or down until its box clears every label placed before it.
function place(labels: Label[]) {
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  return labels.map((l) => {
    const tx = l.x + (l.anchor === 'end' ? -10 : 10);
    const w = l.text.length * 6.6;
    const x0 = l.anchor === 'end' ? tx - w : tx;
    let ty = l.y + (l.above ? -9 : 17);
    const hits = () => boxes.some((b) => x0 < b.x1 && x0 + w > b.x0 && ty - 12 < b.y1 && ty + 3 > b.y0);
    for (let n = 1; hits() && n < 8; n++) ty += (l.above ? -1 : 1) * 15;
    boxes.push({ x0, x1: x0 + w, y0: ty - 12, y1: ty + 3 });
    return { ...l, tx, ty };
  });
}

function Chart({ metric, series, width, focus, picked, onPick }: {
  metric: Metric; series: Series[]; width: number; focus: string | null; picked: string; onPick: (id: string) => void;
}) {
  const height = width < 520 ? 210 : 260;
  const left = 46;
  const right = 14;
  const top = 30;
  const bottom = 28;
  const plotW = Math.max(120, width - left - right);
  const x = (r: Run) => left + 16 + (column(r.effort) / (EFFORTS.length - 1)) * (plotW - 32);
  const y = (v: number) => top + height - (v / metric.max) * height;
  const ticks: number[] = [];
  for (let v = 0; v <= metric.max + 1e-9; v += metric.step) ticks.push(v);
  const labels: Label[] = [];

  return (
    <figure className="not-prose my-8">
      <figcaption className="mb-2">
        <span className="block text-base font-semibold text-fd-foreground">{metric.title}</span>
        <span className="block text-sm text-fd-muted-foreground">{metric.sub}</span>
      </figcaption>
      <svg width={width} height={top + height + bottom} role="img" className="block max-w-full overflow-visible"
        aria-label={`${metric.title}: one line per agent and model, across efforts`} style={{ fontFamily: 'inherit' }}>
        <text x={0} y={12} fontSize={12} fontWeight={600} className="fill-fd-muted-foreground">{metric.axis}</text>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={left} x2={left + plotW} y1={y(v)} y2={y(v)} className="stroke-fd-border" />
            {v > 0 && <text x={left - 8} y={y(v) + 4} textAnchor="end" fontSize={12} className="fill-fd-muted-foreground tabular-nums">{metric.tick(v)}</text>}
          </g>
        ))}
        {EFFORTS.map((e, i) => (
          <text key={e} x={left + 16 + (i / (EFFORTS.length - 1)) * (plotW - 32)} y={top + height + 18} textAnchor="middle" fontSize={12}
            className="fill-fd-muted-foreground">{e}</text>
        ))}
        {series.map((s) => {
          const faded = focus !== null && focus !== s.key;
          const color = tone(s.agent);
          const points = s.runs.map((r) => `${x(r)},${y(metric.value(r))}`).join(' ');
          s.runs.forEach((r, i) => {
            if (focus === s.key || (focus === null && r.id === picked)) {
              const px = x(r);
              labels.push({ x: px, y: y(metric.value(r)), color,
                text: `${focus === s.key ? '' : `${r.model}, `}${short(r.effort)}: ${metric.text(metric.value(r))}`,
                anchor: px > left + plotW - 150 ? 'end' : 'start', above: focus === s.key ? i % 2 === 0 : y(metric.value(r)) > top + 30 });
            }
          });
          return (
            <g key={s.key} opacity={faded ? 0.12 : 1} style={{ transition: 'opacity .15s' }}>
              {s.runs.length > 1 && (
                <polyline points={points} fill="none" stroke={color} strokeWidth={focus === s.key ? 3 : 2}
                  strokeDasharray={s.previous ? '6 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
              )}
              {s.runs.map((r) => (
                <circle key={r.id} cx={x(r)} cy={y(metric.value(r))} r={r.id === picked ? 7 : 5}
                  fill={s.previous ? 'var(--color-fd-background)' : color} stroke={s.previous ? color : 'var(--color-fd-background)'}
                  strokeWidth={2} className="cursor-pointer" tabIndex={0} role="button"
                  aria-label={`${r.agent}, ${r.model}, ${r.effort}: ${metric.text(metric.value(r))} per 1 minute of video`}
                  onClick={() => onPick(r.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onPick(r.id); }}>
                  <title>{`${r.agent}, ${r.model}, ${r.effort}: ${metric.text(metric.value(r))}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {place(labels).map((l, i) => (
          <text key={i} x={l.tx} y={l.ty} textAnchor={l.anchor} fontSize={12}
            fontWeight={600} fill={l.color} stroke="var(--color-fd-background)" strokeWidth={4} paintOrder="stroke">{l.text}</text>
        ))}
      </svg>
    </figure>
  );
}

export function CompareCharts({ runs }: { runs: Run[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [focus, setFocus] = useState<string | null>(null);
  const [picked, setPicked] = useState(runs[0]?.id ?? '');
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const series = seriesOf(runs);
  const run = runs.find((r) => r.id === picked) ?? runs[0];

  return (
    <div ref={box} className="not-prose compare-charts my-6">
      <div role="group" aria-label="Follow one model" className="flex flex-wrap gap-x-4 gap-y-1 border-y border-fd-border py-2.5 text-sm">
        <button type="button" aria-pressed={focus === null} onClick={() => setFocus(null)}
          className="min-h-8 text-fd-muted-foreground aria-pressed:font-semibold aria-pressed:text-fd-foreground">All</button>
        {series.map((s) => (
          <button key={s.key} type="button" aria-pressed={focus === s.key} onClick={() => setFocus(focus === s.key ? null : s.key)}
            className="inline-flex min-h-8 items-center gap-2 text-fd-muted-foreground aria-pressed:font-semibold aria-pressed:text-fd-foreground">
            <span aria-hidden className="inline-block h-[3px] w-4 rounded" style={{
              background: s.previous ? `repeating-linear-gradient(90deg, ${tone(s.agent)} 0 4px, transparent 4px 7px)` : tone(s.agent),
            }} />
            {s.agent}, {s.model}{s.previous ? ' (previous version)' : ''}
          </button>
        ))}
      </div>
      {METRICS.map((m) => (
        <Chart key={m.key} metric={m} series={series} width={width} focus={focus} picked={picked} onPick={setPicked} />
      ))}
      <p className="text-sm text-fd-muted-foreground">
        One video per model and effort, the reviewer off. A line joins one model&apos;s efforts; dashed lines were made on the previous
        version. Pick a point to see that video.
      </p>
      {run && (
        <div aria-live="polite" className="mt-5 rounded-xl border border-fd-border bg-fd-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: tone(run.agent) }} />
            <span className="font-semibold">{run.agent}, {run.model}, {run.effort}</span>
            {previous(run) && <span className="text-sm text-fd-muted-foreground">made on the previous version</span>}
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><dt className="text-xs text-fd-muted-foreground">Minutes of making per 1 min of video</dt>
              <dd className="text-2xl font-semibold tabular-nums">{run.perVideoMinute.makingMinutes.toFixed(1)}</dd></div>
            <div><dt className="text-xs text-fd-muted-foreground">Tokens per 1 min of video</dt>
              <dd className="text-2xl font-semibold tabular-nums">{run.perVideoMinute.tokensM.toFixed(1)} million</dd></div>
            <div><dt className="text-xs text-fd-muted-foreground">API equivalent per 1 min of video (estimate)</dt>
              <dd className="text-2xl font-semibold tabular-nums">${run.perVideoMinute.apiCostUsd.toFixed(2)}</dd></div>
          </dl>
          <p className="mt-3 text-sm text-fd-muted-foreground">
            Video {length(run.videoSeconds)} long, made in {run.makingMinutes.toFixed(1)} minutes, {run.tokensM.toFixed(1)} million tokens,
            ${run.apiCostUsd.toFixed(2)} in all. {run.topic}, {run.style} style, {run.date}.
          </p>
          <p className="mt-2 text-sm">
            {run.video
              ? <a href={run.video} target="_blank" rel="noreferrer" className="font-semibold text-fd-primary underline underline-offset-4">Watch this video</a>
              : <span className="text-fd-muted-foreground">Video not online yet: <code className="break-all text-xs">{run.file}</code></span>}
          </p>
        </div>
      )}
    </div>
  );
}
