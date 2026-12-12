"use client";

import { useMemo, useRef, useState } from "react";
import { MODES } from "@/lib/map";
import { fill } from "@/lib/text";
import { useTrips } from "@/lib/trip-store";
import {
  distanceKm,
  EARTH_CIRCUMFERENCE_KM,
  mergeTrips,
  MODE_COLOURS,
  parseTrips,
  REASONS,
  SEATS,
  tripMinutes,
  tripStats,
  type Trip,
  type TripStop,
} from "@/lib/trips";
import type { Dictionary } from "../dictionaries";
import { Breakdown, LineChart, TopCard } from "./charts";
import { TripForm } from "./trip-form";
import { TripMap } from "./trip-map";

/** Props for the trip log and its overview. */
interface TripLogProps {
  /** UI language. */
  lang: string;
  /** UI strings for the trip pages. */
  labels: Dictionary["trips"];
  /** Names for each kind of vehicle. */
  modes: Dictionary["map"]["modes"];
}

/** Slice colours for seat and reason breakdowns, with the last one for "not given". */
const SLICE_COLOURS = ["#1d5ba6", "#e8590c", "#2b8a3e", "#ae3ec9", "#9ba6ae"];

export function TripLog({ lang, labels, modes }: TripLogProps) {
  const { trips, save, ready } = useTrips();
  const [editing, setEditing] = useState<Trip | "new" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const formTop = useRef<HTMLDivElement>(null);

  const numbers = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const decimals = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }), [lang]);
  const format = (n: number) => numbers.format(n);
  const stats = useMemo(
    () => tripStats(trips, (mode, route) => `${modes[mode]} ${route}`),
    [trips, modes],
  );
  const knownStops = useMemo(() => {
    const seen = new Map<string, TripStop>();
    for (const trip of trips) for (const stop of [trip.from, trip.to]) if (!seen.has(stop.name)) seen.set(stop.name, stop);
    return [...seen.values()];
  }, [trips]);

  const store = (next: Trip[], done?: string) => {
    if (!save(next)) {
      setMessage(labels.list.saveFailed);
      return false;
    }
    setMessage(done ?? null);
    return true;
  };

  const openForm = (trip: Trip | "new") => {
    setEditing(trip);
    requestAnimationFrame(() => formTop.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const exportTrips = () => {
    const blob = new Blob([JSON.stringify({ trips }, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `trips-${new Date().toLocaleDateString("sv-SE")}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const importTrips = async (file: File) => {
    const parsed = parseTrips(await file.text());
    if (!parsed) {
      setMessage(labels.list.importFailed);
      return;
    }
    const template = parsed.skipped ? labels.list.importSkipped : labels.list.imported;
    store(mergeTrips(trips, parsed.trips), fill(template, { n: parsed.trips.length, skipped: parsed.skipped }));
  };

  const hours = Math.floor(stats.minutes / 60);
  const usedModes = MODES.filter((mode) => stats.modes[mode] > 0);

  return (
    <div className="mt-6">
      <TripMap trips={trips} labels={labels} />
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        {MODES.map((mode) => (
          <li key={mode} className="flex items-center gap-2">
            <span className="inline-block h-1 w-5 rounded-full" style={{ background: MODE_COLOURS[mode] }} aria-hidden="true" />
            {modes[mode]}
          </li>
        ))}
      </ul>

      <section className="mt-6 grid overflow-hidden rounded-md border border-rule bg-surface shadow-sm sm:grid-cols-2 lg:grid-cols-[auto_1fr_1fr_1fr_1fr]">
        <div className="sign flex items-center justify-center rounded-none border-0 px-6 py-5 sm:col-span-2 lg:col-span-1">
          <p className="sign-text text-2xl uppercase">{labels.nav}</p>
        </div>
        <div className="px-5 py-4">
          <p>
            <span className="text-4xl font-bold tabular-nums">{format(stats.trips)}</span>{" "}
            <span className="text-2xl text-muted">{stats.trips === 1 ? labels.summary.tripsOne : labels.summary.trips}</span>
          </p>
          <ul className="mt-1 text-muted">
            {usedModes.map((mode) => (
              <li key={mode}>
                <span className="font-bold text-ink tabular-nums">{format(stats.modes[mode])}</span> {labels.modesLower[mode]}
              </li>
            ))}
          </ul>
        </div>
        <div className="px-5 py-4">
          <p>
            <span className="text-4xl font-bold tabular-nums">{format(Math.round(stats.km))}</span>{" "}
            <span className="text-2xl text-muted">{labels.summary.km}</span>
          </p>
          <p className="mt-1 text-muted">
            {fill(labels.summary.aroundEarth, { n: new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(stats.km / EARTH_CIRCUMFERENCE_KM) })}
          </p>
          <p className="text-muted">{labels.summary.straightLine}</p>
        </div>
        <div className="px-5 py-4">
          <p>
            <span className="text-4xl font-bold tabular-nums">{format(hours)}</span>{" "}
            <span className="text-2xl text-muted">{labels.summary.hours}</span>{" "}
            <span className="text-4xl font-bold tabular-nums">{format(stats.minutes % 60)}</span>{" "}
            <span className="text-2xl text-muted">{labels.summary.minutes}</span>
          </p>
          <p className="mt-1 text-muted">{fill(labels.summary.days, { n: decimals.format(stats.minutes / 1440) })}</p>
        </div>
        <div className="px-5 py-4">
          <p>
            <span className="text-4xl font-bold tabular-nums">{decimals.format(stats.co2Kg)}</span>{" "}
            <span className="text-2xl text-muted">{labels.summary.co2}</span>
          </p>
          <p className="mt-1 text-muted">{labels.summary.co2Note}</p>
        </div>
      </section>

      <section className="mt-6 grid gap-6 rounded-md border border-rule bg-surface p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
        <Breakdown
          title={labels.breakdowns.mode}
          format={format}
          slices={MODES.map((mode) => ({ label: labels.modesLower[mode], value: stats.modes[mode], colour: MODE_COLOURS[mode] }))}
        />
        <Breakdown
          title={labels.breakdowns.seat}
          format={format}
          slices={[...SEATS, "unknown" as const].map((seat, i) => ({
            label: labels.seats[seat],
            value: stats.seats[seat],
            colour: seat === "unknown" ? SLICE_COLOURS[4] : SLICE_COLOURS[i],
          }))}
        />
        <Breakdown
          title={labels.breakdowns.reason}
          format={format}
          slices={[...REASONS, "unknown" as const].map((reason, i) => ({
            label: labels.reasons[reason],
            value: stats.reasons[reason],
            colour: SLICE_COLOURS[i],
          }))}
        />
      </section>

      <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <TopCard title={labels.top.stops} ranking={stats.stops} totalLabel={labels.top.totalStops} labels={labels.top} format={format} />
        <TopCard title={labels.top.routes} ranking={stats.routes} totalLabel={labels.top.totalRoutes} labels={labels.top} format={format} />
        <TopCard title={labels.top.operators} ranking={stats.operators} totalLabel={labels.top.totalOperators} labels={labels.top} format={format} />
        <TopCard title={labels.top.vehicles} ranking={stats.vehicles} totalLabel={labels.top.totalVehicles} labels={labels.top} format={format} />
        <TopCard title={labels.top.journeys} ranking={stats.journeys} totalLabel={labels.top.totalJourneys} labels={labels.top} format={format} />
        <section className="flex flex-col justify-end rounded-md border border-rule bg-surface p-4 shadow-sm">
          <p className="text-6xl font-bold tabular-nums">{format(stats.years.length)}</p>
          <p className="text-muted">{stats.years.length === 1 ? labels.charts.yearsTotalOne : labels.charts.yearsTotal}</p>
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <LineChart
            title={labels.charts.years}
            labels={stats.years.length ? stats.years.map((y) => String(y.year)) : ["–"]}
            values={stats.years.length ? stats.years.map((y) => y.trips) : [0]}
            format={format}
          />
        </div>
        <LineChart title={labels.charts.months} labels={labels.charts.monthNames} values={stats.months} format={format} />
        <LineChart title={labels.charts.weekdays} labels={labels.charts.weekdayNames} values={stats.weekdays} format={format} />
      </div>

      <div ref={formTop} className="scroll-mt-4" />
      <section className="mt-10">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-2xl font-bold">{labels.list.title}</h2>
          <button type="button" onClick={() => openForm("new")} className="rounded-md bg-led px-4 py-2 font-bold text-housing hover:brightness-110">
            {labels.add}
          </button>
          <button type="button" onClick={exportTrips} disabled={!trips.length} className="rounded-md border border-ink px-4 py-2 disabled:opacity-50">
            {labels.list.export}
          </button>
          <button type="button" onClick={() => fileInput.current?.click()} className="rounded-md border border-ink px-4 py-2">
            {labels.list.import}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) importTrips(file);
              event.target.value = "";
            }}
          />
        </div>
        {message && (
          <p role="status" className="mt-3">
            {message}
          </p>
        )}
        {editing && (
          <TripForm
            key={editing === "new" ? "new" : editing.id}
            trip={editing === "new" ? undefined : editing}
            knownStops={knownStops}
            lang={lang}
            labels={labels}
            modes={modes}
            onCancel={() => setEditing(null)}
            onSave={(trip) => {
              if (store(mergeTrips(trips, [trip]))) setEditing(null);
            }}
          />
        )}
        {!ready ? (
          <p className="mt-4 text-muted">{labels.loading}</p>
        ) : trips.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed border-rule p-6 text-muted">{labels.empty}</p>
        ) : (
          <ul className="mt-4 divide-y divide-rule rounded-md border border-rule bg-surface">
            {trips.map((trip) => {
              const minutes = tripMinutes(trip);
              return (
                <li key={trip.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                  <span className="inline-block h-8 w-1.5 shrink-0 rounded-full" style={{ background: MODE_COLOURS[trip.mode] }} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">
                      {trip.from.name} – {trip.to.name}
                    </p>
                    <p className="text-sm text-muted">
                      {[
                        trip.date,
                        trip.departure && trip.arrival ? `${trip.departure}–${trip.arrival}` : trip.departure,
                        trip.route ? `${modes[trip.mode]} ${trip.route}` : modes[trip.mode],
                        trip.operator,
                        trip.vehicle,
                        `${format(Math.round(distanceKm(trip.from, trip.to)))} km`,
                        minutes != null ? `${format(minutes)} min` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <button type="button" onClick={() => openForm(trip)} className="text-stop underline-offset-4 hover:underline">
                    {labels.list.edit}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(labels.list.confirmDelete)) store(trips.filter((t) => t.id !== trip.id));
                    }}
                    className="text-danger underline-offset-4 hover:underline"
                  >
                    {labels.list.delete}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
