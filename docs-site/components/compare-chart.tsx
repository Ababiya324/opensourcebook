// One chart on the comparison page: a bar per video, from docs/guide/compare-models.json (scripts/content.mjs puts
// the runs in where the page says <!-- chart: time, compare-models.json -->). Plain SVG, no script: hovering a bar
// shows that video's numbers, and a bar with a video link opens the video.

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
  perVideoMinute: { makingMinutes: number; apiCostUsd: number };
  video: string | null;
};

const metrics = {
  time: { value: (r: Run) => r.perVideoMinute.makingMinutes, text: (n: number) => n.toFixed(1), unit: 'minutes of making per 1 minute of video' },
  cost: { value: (r: Run) => r.perVideoMinute.apiCostUsd, text: (n: number) => `$${n.toFixed(2)}`, unit: 'API equivalent per 1 minute of video (estimate)' },
};

const length = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function details(r: Run) {
  return [
    `${r.agent}, ${r.model}, ${r.effort}${r.version === 'this version' ? '' : ` (${r.version})`}`,
    `${r.perVideoMinute.makingMinutes.toFixed(1)} minutes of making per minute of video`,
    `$${r.perVideoMinute.apiCostUsd.toFixed(2)} API equivalent per minute of video`,
    `Video ${length(r.videoSeconds)} long, made in ${r.makingMinutes.toFixed(1)} minutes, $${r.apiCostUsd.toFixed(2)} in all`,
    `${r.topic}, ${r.style} style, ${r.date}`,
    ...(r.video ? ['Click to watch'] : []),
  ].join('\n');
}

export function CompareChart({ metric, runs }: { metric: keyof typeof metrics; runs: Run[] }) {
  const m = metrics[metric];
  const rows = [...runs].sort((a, b) => m.value(a) - m.value(b));
  const max = Math.max(...rows.map(m.value));
  const label = 250;
  const width = 700;
  const bar = width - label - 60;
  const row = 24;
  const height = rows.length * row + 30;
  return (
    <figure className="not-prose my-6">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={`${m.unit}, one bar per video`}
        style={{ fontSize: 12, fontFamily: 'inherit' }}>
        {rows.map((r, i) => {
          const y = i * row;
          const v = m.value(r);
          const content = (
            <g>
              <title>{details(r)}</title>
              <rect x={0} y={y} width={width} height={row} fill="transparent" />
              <text x={label - 8} y={y + 16} textAnchor="end" fill="currentColor">
                {`${r.agent} · ${r.model} · ${r.effort.split(' ')[0]}${r.version === 'this version' ? '' : ' *'}`}
              </text>
              <rect x={label} y={y + 5} width={Math.max(2, (v / max) * bar)} height={row - 10} rx={3}
                fill="var(--color-fd-primary, currentColor)" opacity={r.version === 'this version' ? 0.85 : 0.4} />
              <text x={label + (v / max) * bar + 6} y={y + 16} fill="currentColor">{m.text(v)}</text>
            </g>
          );
          return r.video
            ? <a key={r.id} href={r.video} target="_blank" rel="noreferrer">{content}</a>
            : <g key={r.id}>{content}</g>;
        })}
        <text x={label} y={height - 8} fill="currentColor" opacity={0.7}>{m.unit}</text>
      </svg>
      <figcaption className="text-sm opacity-70">
        One video per bar, the reviewer off. Hover a bar for that video&apos;s numbers. * made on the previous version.
      </figcaption>
    </figure>
  );
}
