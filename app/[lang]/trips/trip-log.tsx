"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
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
  /** Google Maps JavaScript API key, if configured. */
  apiKey: string | undefined;
  /** UI language. */
  lang: string;
  /** UI strings for the trip pages. */
  labels: Dictionary["trips"];
  /** Names for each kind of vehicle. */
  modes: Dictionary["map"]["modes"];
  /** Account tag of the signed-in visitor, whose trips are saved to their account, or null when signed out. */
  account: string | null;
}

/** Slice colours for seat and reason breakdowns, with the last one for "not given". */
const SLICE_COLOURS = ["#1d5ba6", "#e8590c", "#2b8a3e", "#ae3ec9", "#9ba6ae"];

export function TripLog({ apiKey, lang, labels, modes, account }: TripLogProps) {
  const { trips, save, ready, syncFailed } = useTrips(account);
  const [editing, setEditing] = useState<Trip | "new" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rankBy, setRankBy] = useState<"trips" | "km">("trips");
  const fileInput = useRef<HTMLInputElement>(null);
  const formTop = useRef<HTMLDivElement>(null);
  const current = useRef(trips);
  useLayoutEffect(() => {
    current.current = trips;
  }, [trips]);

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
    const parsed = await file.text().then(parseTrips, () => null);
    if (!parsed) {
      setMessage(labels.list.importFailed);
      return;
    }
    const template = parsed.skipped ? labels.list.importSkipped : labels.list.imported;
    store(mergeTrips(current.current, parsed.trips), fill(template, { n: parsed.trips.length, skipped: parsed.skipped }));
  };

  const hours = Math.floor(stats.minutes / 60);
  const secondary = "rounded-md border border-rule bg-surface px-4 py-2 hover:border-ink disabled:opacity-50";

  return (
    <div className="mt-6">
      <div ref={formTop} className="flex scroll-mt-4 flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!ready}
          onClick={() => openForm("new")}
          className="w-full rounded-md bg-led px-5 py-2.5 font-bold text-housing hover:brightness-110 sm:w-auto"
        >
          {labels.add}
        </button>
        <button type="button" onClick={exportTrips} disabled={!trips.length} className={secondary}>
          {labels.list.export}
        </button>
        <button type="button" disabled={!ready} onClick={() => fileInput.current?.click()} className={secondary}>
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
      {syncFailed && (
        <p role="alert" className="mt-3 rounded-md border border-danger px-3 py-2 text-sm text-danger">
          {ready ? labels.list.syncFailed : labels.list.loadFailed}
        </p>
      )}
      {message && (
        <p role="status" className="mt-3 rounded-md border border-rule bg-surface px-3 py-2 text-sm">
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

      <div className="mt-6">
        <TripMap apiKey={apiKey} lang={lang} trips={trips} labels={labels} />
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {MODES.map((mode) => (
            <li key={mode} className="flex items-center gap-2">
              <span className="inline-block h-1 w-5 rounded-full" style={{ background: MODE_COLOURS[mode] }} aria-hidden="true" />
              {modes[mode]}
            </li>
          ))}
        </ul>
      </div>

      {!ready ? (
        syncFailed ? null : <p className="mt-6 text-muted">{labels.loading}</p>
      ) : trips.length === 0 ? (
        <p className="mt-6 rounded-md border border-dashed border-rule p-6 text-muted">{labels.empty}</p>
      ) : (
        <>
          <section className="mt-6 grid gap-px overflow-hidden rounded-md border border-rule bg-rule shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="bg-surface px-5 py-4">
              <p>
                <span className="text-3xl font-bold tabular-nums sm:text-4xl">{format(stats.trips)}</span>{" "}
                <span className="text-lg text-muted">{stats.trips === 1 ? labels.summary.tripsOne : labels.summary.trips}</span>
              </p>
              <p className="mt-1 text-sm text-muted">
                {format(stats.years.length)} {stats.years.length === 1 ? labels.charts.yearsTotalOne : labels.charts.yearsTotal}
              </p>
            </div>
            <div className="bg-surface px-5 py-4">
              <p>
                <span className="text-3xl font-bold tabular-nums sm:text-4xl">{format(Math.round(stats.km))}</span>{" "}
                <span className="text-lg text-muted">{labels.summary.km}</span>
              </p>
              <p className="mt-1 text-sm text-muted">
                {fill(labels.summary.aroundEarth, { n: new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(stats.km / EARTH_CIRCUMFERENCE_KM) })}
              </p>
              <p className="text-xs text-muted">{labels.summary.straightLine}</p>
            </div>
            <div className="bg-surface px-5 py-4">
              <p className="whitespace-nowrap">
                <span className="text-3xl font-bold tabular-nums sm:text-4xl">{format(hours)}</span>{" "}
                <span className="text-lg text-muted">{labels.summary.hours}</span>{" "}
                <span className="text-3xl font-bold tabular-nums sm:text-4xl">{format(stats.minutes % 60)}</span>{" "}
                <span className="text-lg text-muted">{labels.summary.minutes}</span>
              </p>
              <p className="mt-1 text-sm text-muted">{fill(labels.summary.days, { n: decimals.format(stats.minutes / 1440) })}</p>
            </div>
            <div className="bg-surface px-5 py-4">
              <p>
                <span className="text-3xl font-bold tabular-nums sm:text-4xl">{decimals.format(stats.co2Kg)}</span>{" "}
                <span className="text-lg text-muted">{labels.summary.co2}</span>
              </p>
              <p className="mt-1 text-xs text-muted">{labels.summary.co2Note}</p>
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

          <section className="mt-6">
            <div className="flex items-center justify-end gap-3">
              <span className="text-sm text-muted" id="rank-by">
                {labels.top.rankBy}
              </span>
              <div className="inline-flex rounded-md border border-rule bg-surface p-0.5 text-sm font-bold" role="group" aria-labelledby="rank-by">
                {(["trips", "km"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={rankBy === option}
                    onClick={() => setRankBy(option)}
                    className={`rounded px-3 py-1 ${rankBy === option ? "bg-ink text-street" : "text-muted hover:text-ink"}`}
                  >
                    {option === "trips" ? labels.top.byTrips : labels.top.byKm}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <TopCard title={labels.top.stops} ranking={stats.stops} by={rankBy} totalLabel={labels.top.totalStops} empty={labels.top.none} format={format} />
              <TopCard title={labels.top.routes} ranking={stats.routes} by={rankBy} totalLabel={labels.top.totalRoutes} empty={labels.top.none} format={format} />
              <TopCard title={labels.top.operators} ranking={stats.operators} by={rankBy} totalLabel={labels.top.totalOperators} empty={labels.top.none} format={format} />
              <TopCard title={labels.top.vehicles} ranking={stats.vehicles} by={rankBy} totalLabel={labels.top.totalVehicles} empty={labels.top.none} format={format} />
              <TopCard
                title={labels.top.journeys}
                ranking={stats.journeys}
                by={rankBy}
                totalLabel={labels.top.totalJourneys}
                empty={labels.top.none}
                format={format}
                className="sm:col-span-2"
              />
            </div>
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <LineChart title={labels.charts.years} labels={stats.years.map((y) => String(y.year))} values={stats.years.map((y) => y.trips)} format={format} />
            <LineChart title={labels.charts.months} labels={labels.charts.monthNames} values={stats.months} format={format} />
            <LineChart title={labels.charts.weekdays} labels={labels.charts.weekdayNames} values={stats.weekdays} format={format} />
          </div>

          <section className="mt-10">
            <h2 className="text-2xl font-bold">{labels.list.title}</h2>
            <ul className="mt-4 divide-y divide-rule rounded-md border border-rule bg-surface">
              {trips.map((trip) => {
                const minutes = tripMinutes(trip);
                return (
                  <li key={trip.id} className="flex items-center gap-x-3 px-4 py-3">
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
                    <div className="flex shrink-0 flex-col gap-1 text-sm sm:flex-row">
                      <button type="button" onClick={() => openForm(trip)} className="rounded px-2 py-1 text-muted hover:bg-street hover:text-ink">
                        {labels.list.edit}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(labels.list.confirmDelete) && store(trips.filter((t) => t.id !== trip.id))) {
                            if (editing && editing !== "new" && editing.id === trip.id) setEditing(null);
                          }
                        }}
                        className="rounded px-2 py-1 text-muted hover:bg-street hover:text-danger"
                      >
                        {labels.list.delete}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
