"use client";

import type { Ranking } from "@/lib/trips";

/** One slice of a breakdown ring. */
export interface Slice {
  /** Label shown beside the count. */
  label: string;
  /** Number of trips. */
  value: number;
  /** Slice colour. */
  colour: string;
}

/** Props for a ring chart with its legend. */
interface BreakdownProps {
  /** Heading above the chart. */
  title: string;
  /** Slices in legend order. */
  slices: Slice[];
  /** Formats counts for the UI language. */
  format: (n: number) => string;
}

export function Breakdown({ title, slices, format }: BreakdownProps) {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const radius = 15.9155;
  let offset = 25;
  return (
    <section>
      <h3 className="text-sm font-bold uppercase tracking-wider text-muted">{title}</h3>
      <div className="mt-3 flex items-center gap-5">
        <svg viewBox="0 0 42 42" className="size-20 shrink-0 sm:size-24" aria-hidden="true">
          <circle cx="21" cy="21" r={radius} fill="none" stroke="var(--rule)" strokeWidth="7" />
          {total > 0 &&
            slices.map((slice) => {
              const share = (slice.value / total) * 100;
              const circle = (
                <circle
                  key={slice.label}
                  cx="21"
                  cy="21"
                  r={radius}
                  fill="none"
                  stroke={slice.colour}
                  strokeWidth="7"
                  strokeDasharray={`${share} ${100 - share}`}
                  strokeDashoffset={offset}
                />
              );
              offset -= share;
              return circle;
            })}
        </svg>
        <ul className="text-[15px] leading-snug">
          {slices
            .filter((slice) => slice.value > 0)
            .map((slice) => (
              <li key={slice.label} className="flex items-center gap-2">
                <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: slice.colour }} aria-hidden="true" />
                <span className="min-w-[2.5ch] text-right font-bold tabular-nums">{format(slice.value)}</span> {slice.label}
              </li>
            ))}
        </ul>
      </div>
    </section>
  );
}

/** Props for a top-list card. */
interface TopCardProps {
  /** Card heading, e.g. "Top stops". */
  title: string;
  /** The list ranked by trips and by kilometres. */
  ranking: Ranking;
  /** What the list is ranked by. */
  by: "trips" | "km";
  /** Word after the total, e.g. "stops". */
  totalLabel: string;
  /** Text shown when the list is empty. */
  empty: string;
  /** Formats counts for the UI language. */
  format: (n: number) => string;
  /** Extra classes for the card, such as a column span. */
  className?: string;
}

export function TopCard({ title, ranking, by, totalLabel, empty, format, className = "" }: TopCardProps) {
  const list = ranking[by];
  const max = Math.max(1, ...list.entries.map((e) => e[by]));
  return (
    <section className={`sign flex flex-col px-4 pb-4 pt-3 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="sign-text text-xl uppercase">{title}</h3>
        <p className="shrink-0 text-sm text-[#f2e6c9]">
          <span className="font-bold tabular-nums text-led">{format(list.total)}</span> {totalLabel}
        </p>
      </div>
      {list.entries.length ? (
        <ol className="mt-3 space-y-2">
          {list.entries.map((entry) => (
            <li
              key={entry.name}
              className={`grid items-center gap-3 text-sm text-[#f2e6c9] ${by === "km" ? "grid-cols-[minmax(0,1fr)_minmax(3.5rem,30%)_5.25rem]" : "grid-cols-[minmax(0,1fr)_minmax(4rem,40%)_2.5rem]"}`}
            >
              <span className="truncate" title={entry.name}>
                {entry.name}
              </span>
              <span className="h-2 overflow-hidden rounded-sm bg-white/10">
                <span
                  className="block h-full rounded-sm bg-led shadow-[0_0_6px_rgb(255_178_26/0.5)]"
                  style={{ width: `${Math.max(4, (entry[by] / max) * 100)}%` }}
                />
              </span>
              <span className="whitespace-nowrap text-right font-bold tabular-nums text-led">
                {by === "trips" ? format(entry.trips) : `${format(Math.round(entry.km))} km`}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-sm text-[#f2e6c9]">{empty}</p>
      )}
    </section>
  );
}

/** Props for a line chart of trip counts. */
interface LineChartProps {
  /** Heading above the chart. */
  title: string;
  /** Label for each point along the bottom. */
  labels: string[];
  /** Trip count for each point. */
  values: number[];
  /** Formats counts for the UI language. */
  format: (n: number) => string;
}

/** Gaps between axis ticks that read as round numbers. */
const TICK_STEPS = [1, 2, 5, 10, 20, 25, 50];

function tickStep(value: number) {
  const raw = Math.max(1, value) / 4;
  const scale = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  return (TICK_STEPS.find((step) => step * scale >= raw) ?? 100) * scale;
}

export function LineChart({ title, labels, values, format }: LineChartProps) {
  const width = 320;
  const height = 170;
  const pad = { left: 28, right: 18, top: 10, bottom: 24 };
  const step = tickStep(Math.max(0, ...values));
  const max = step * 4;
  const x = (i: number) => pad.left + (values.length > 1 ? (i / (values.length - 1)) * (width - pad.left - pad.right) : (width - pad.left - pad.right) / 2);
  const y = (v: number) => pad.top + (1 - v / max) * (height - pad.top - pad.bottom);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const ticks = [0, step, step * 2, step * 3, max];
  return (
    <section className="rounded-md border border-rule bg-surface p-4 shadow-sm">
      <h3 className="text-sm font-bold uppercase tracking-wider text-muted">{title}</h3>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 w-full" role="img" aria-label={`${title}: ${labels.map((l, i) => `${l} ${values[i]}`).join(", ")}`}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="var(--rule)" strokeWidth="1" />
            <text x={pad.left - 6} y={y(tick) + 3.5} textAnchor="end" fontSize="11" fill="var(--muted)">
              {format(tick)}
            </text>
          </g>
        ))}
        {values.length > 1 && (
          <polygon
            points={`${x(0)},${y(0)} ${points.join(" ")} ${x(values.length - 1)},${y(0)}`}
            fill="var(--stop)"
            fillOpacity="0.12"
          />
        )}
        <polyline points={points.join(" ")} fill="none" stroke="var(--stop)" strokeWidth="2" strokeLinejoin="round" />
        {values.map((v, i) => (
          <g key={labels[i]}>
            <circle cx={x(i)} cy={y(v)} r="3" fill="var(--surface)" stroke="var(--stop)" strokeWidth="1.75">
              <title>{`${labels[i]}: ${format(v)}`}</title>
            </circle>
            <text x={x(i)} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--ink)">
              {labels[i]}
            </text>
          </g>
        ))}
      </svg>
    </section>
  );
}
