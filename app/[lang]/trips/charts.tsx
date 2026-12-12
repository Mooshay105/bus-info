"use client";

import { useState } from "react";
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
        <svg viewBox="0 0 42 42" className="size-24 shrink-0" aria-hidden="true">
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
          {slices.map((slice) => (
            <li key={slice.label} className={`flex items-center gap-2 ${slice.value ? "" : "text-muted"}`}>
              <span className="inline-block size-2.5 rounded-full" style={{ background: slice.colour }} aria-hidden="true" />
              <span className="font-bold tabular-nums">{format(slice.value)}</span> {slice.label}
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
  /** Word after the total, e.g. "stops". */
  totalLabel: string;
  /** UI strings for the ranking switch and the empty state. */
  labels: { byTrips: string; byKm: string; none: string };
  /** Formats counts for the UI language. */
  format: (n: number) => string;
}

export function TopCard({ title, ranking, totalLabel, labels, format }: TopCardProps) {
  const [by, setBy] = useState<"trips" | "km">("trips");
  const list = ranking[by];
  const max = Math.max(1, ...list.entries.map((e) => e[by]));
  return (
    <section className="flex flex-col overflow-hidden rounded-md border border-rule bg-surface shadow-sm">
      <div className="sign rounded-none border-0 border-b-4 px-4 pb-4 pt-3">
        <h3 className="sign-text text-xl uppercase">{title}</h3>
        {list.entries.length ? (
          <ol className="mt-3 space-y-1.5">
            {list.entries.map((entry) => (
              <li key={entry.name} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 text-sm text-[#f2e6c9]">
                <span className="truncate" title={entry.name}>
                  {entry.name}
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className="h-2.5 rounded-sm bg-led shadow-[0_0_6px_rgb(255_178_26/0.5)]"
                    style={{ width: `${Math.max(4, (entry[by] / max) * 100)}%` }}
                  />
                  <span className="shrink-0 font-bold tabular-nums text-led">
                    {by === "trips" ? format(entry.trips) : `${format(Math.round(entry.km))} km`}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-[#f2e6c9]">{labels.none}</p>
        )}
      </div>
      <div className="mt-auto flex items-end justify-between gap-3 px-4 py-3">
        <p>
          <span className="block text-4xl font-bold tabular-nums">{format(list.total)}</span>
          <span className="text-muted">{totalLabel}</span>
        </p>
        <div className="flex flex-col gap-1.5 text-xs font-bold uppercase" role="group" aria-label={title}>
          {(["trips", "km"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={by === option}
              onClick={() => setBy(option)}
              className={`rounded-full border px-3 py-1 ${by === option ? "border-ink bg-ink text-street" : "border-rule text-muted"}`}
            >
              {option === "trips" ? labels.byTrips : labels.byKm}
            </button>
          ))}
        </div>
      </div>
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

function niceMax(value: number) {
  if (value <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / step) * step;
}

export function LineChart({ title, labels, values, format }: LineChartProps) {
  const width = 600;
  const height = 210;
  const pad = { left: 34, right: 14, top: 14, bottom: 30 };
  const max = niceMax(Math.max(0, ...values));
  const x = (i: number) => pad.left + (values.length > 1 ? (i / (values.length - 1)) * (width - pad.left - pad.right) : (width - pad.left - pad.right) / 2);
  const y = (v: number) => pad.top + (1 - v / max) * (height - pad.top - pad.bottom);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  return (
    <section className="rounded-md border border-rule bg-surface p-4 shadow-sm">
      <h3 className="text-sm font-bold uppercase tracking-wider text-muted">{title}</h3>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-2 w-full" role="img" aria-label={`${title}: ${labels.map((l, i) => `${l} ${values[i]}`).join(", ")}`}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="var(--rule)" strokeWidth="1" />
            <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">
              {format(Math.round(tick * 10) / 10)}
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
        <polyline points={points.join(" ")} fill="none" stroke="var(--stop)" strokeWidth="3" strokeLinejoin="round" />
        {values.map((v, i) => (
          <g key={labels[i]}>
            <circle cx={x(i)} cy={y(v)} r="4.5" fill="var(--surface)" stroke="var(--stop)" strokeWidth="2.5">
              <title>{`${labels[i]}: ${format(v)}`}</title>
            </circle>
            <text x={x(i)} y={height - 8} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--ink)">
              {labels[i]}
            </text>
          </g>
        ))}
      </svg>
    </section>
  );
}
