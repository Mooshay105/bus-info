"use client";

import { useEffect, useId, useRef, useState } from "react";
import { searchStops } from "@/lib/geocode";
import { MODES } from "@/lib/map";
import { fill } from "@/lib/text";
import { readTrip, REASONS, SEATS, type Trip, type TripStop } from "@/lib/trips";
import type { Dictionary } from "../dictionaries";

/** Props for the form that logs or edits a trip. */
interface TripFormProps {
  /** Trip being edited, or undefined for a new one. */
  trip?: Trip;
  /** Stops already in the log, offered as suggestions. */
  knownStops: TripStop[];
  /** UI language, for place names and the date default. */
  lang: string;
  /** UI strings for the trip pages. */
  labels: Dictionary["trips"];
  /** Names for each kind of vehicle. */
  modes: Dictionary["map"]["modes"];
  /** Called with the finished trip. */
  onSave: (trip: Trip) => void;
  /** Called when the user gives up. */
  onCancel: () => void;
}

/** Props for one end of a trip. */
interface StopPickerProps {
  /** Field label, "From" or "To". */
  label: string;
  /** Chosen stop, if any. */
  value: TripStop | null;
  /** Called when a stop is chosen or the name is changed. */
  onChange: (stop: TripStop | null, name: string) => void;
  /** Name typed so far. */
  name: string;
  /** Stops already in the log. */
  knownStops: TripStop[];
  /** Stop that searches favour matches around. */
  near: TripStop | null;
  /** UI language. */
  lang: string;
  /** UI strings for the form. */
  labels: Dictionary["trips"]["form"];
}

/** Classes shared by the form inputs. */
const input = "mt-1 w-full rounded-md border border-rule bg-surface px-3 py-2";

function StopPicker({ label, value, onChange, name, knownStops, near, lang, labels }: StopPickerProps) {
  const id = useId();
  const [results, setResults] = useState<(TripStop & { label: string })[] | null>(null);
  const [state, setState] = useState<"idle" | "searching" | "failed">("idle");

  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const find = async () => {
    if (!name.trim()) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setResults(null);
    setState("searching");
    try {
      const matches = await searchStops(name.trim(), lang, near, controller.signal);
      if (controller.signal.aborted) return;
      setResults(matches);
      setState("idle");
    } catch {
      if (!controller.signal.aborted) setState("failed");
    }
  };

  return (
    <div className="min-w-0">
      <label htmlFor={id}>{label}</label>
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          list={`${id}-known`}
          value={name}
          required
          autoComplete="off"
          placeholder={labels.stopPlaceholder}
          className="w-full min-w-0 rounded-md border border-rule bg-surface px-3 py-2"
          onChange={(event) => {
            const typed = event.target.value;
            const known = knownStops.find((stop) => stop.name === typed);
            request.current?.abort();
            setState("idle");
            onChange(known ?? null, typed);
            setResults(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              find();
            }
          }}
        />
        <button type="button" onClick={find} disabled={!name.trim() || state === "searching"} className="shrink-0 rounded-md border border-rule bg-surface px-4 py-2 hover:border-ink">
          {state === "searching" ? labels.searching : labels.find}
        </button>
      </div>
      <datalist id={`${id}-known`}>
        {knownStops.map((stop) => (
          <option key={`${stop.name}${stop.lat}${stop.lon}`} value={stop.name} />
        ))}
      </datalist>
      {state === "failed" && <p className="mt-1 text-sm text-danger">{labels.searchFailed}</p>}
      {results && results.length === 0 && <p className="mt-1 text-sm text-muted">{labels.noResults}</p>}
      {results && results.length > 0 && (
        <fieldset className="mt-2 min-w-0 rounded-md border border-rule p-2">
          <legend className="px-1 text-sm text-muted">{labels.pickStop}</legend>
          {results.map((place, index) => (
            <button
              key={index}
              type="button"
              onClick={() => {
                onChange({ name: place.name, lat: place.lat, lon: place.lon }, place.name);
                setResults(null);
              }}
              className="block w-full rounded px-2 py-1.5 text-left hover:bg-street"
            >
              <span className="font-bold">{place.name}</span>
              <span className="block truncate text-sm text-muted">{place.label}</span>
            </button>
          ))}
        </fieldset>
      )}
      {value && (
        <p className="mt-1 text-sm text-muted">
          {fill(labels.chosen, { lat: value.lat.toFixed(4), lon: value.lon.toFixed(4) })}
        </p>
      )}
    </div>
  );
}

export function TripForm({ trip, knownStops, lang, labels, modes, onSave, onCancel }: TripFormProps) {
  const f = labels.form;
  const [from, setFrom] = useState<TripStop | null>(trip?.from ?? null);
  const [to, setTo] = useState<TripStop | null>(trip?.to ?? null);
  const [fromName, setFromName] = useState(trip?.from.name ?? "");
  const [toName, setToName] = useState(trip?.to.name ?? "");
  const [missing, setMissing] = useState(false);
  const [today] = useState(() => new Date().toLocaleDateString("sv-SE"));

  return (
    <form
      className="mt-4 rounded-md border border-rule bg-surface p-4 shadow-sm sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!from || !to) {
          setMissing(true);
          return;
        }
        const data = Object.fromEntries(new FormData(event.currentTarget));
        const saved = readTrip({
          ...data,
          id: trip?.id ?? crypto.randomUUID(),
          from: { ...from, name: fromName },
          to: { ...to, name: toName },
        });
        if (saved) onSave(saved);
      }}
    >
      <h2 className="text-xl font-bold">{trip ? f.editTitle : f.addTitle}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <StopPicker
          label={f.from}
          value={from}
          name={fromName}
          onChange={(stop, name) => {
            setFrom(stop);
            setFromName(name);
            setMissing(false);
          }}
          knownStops={knownStops}
          near={to ?? knownStops[0] ?? null}
          lang={lang}
          labels={f}
        />
        <StopPicker
          label={f.to}
          value={to}
          name={toName}
          onChange={(stop, name) => {
            setTo(stop);
            setToName(name);
            setMissing(false);
          }}
          knownStops={knownStops}
          near={from ?? knownStops[0] ?? null}
          lang={lang}
          labels={f}
        />
        <label className="block">
          {f.mode}
          <select name="mode" defaultValue={trip?.mode ?? "bus"} className={input}>
            {MODES.map((mode) => (
              <option key={mode} value={mode}>
                {modes[mode]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          {f.date}
          <input type="date" name="date" min="0001-01-01" max="9999-12-31" required defaultValue={trip?.date ?? today} className={input} />
        </label>
        <label className="block">
          {f.departure}
          <input type="time" name="departure" defaultValue={trip?.departure ?? ""} className={input} />
        </label>
        <label className="block">
          {f.arrival}
          <input type="time" name="arrival" defaultValue={trip?.arrival ?? ""} className={input} />
        </label>
        <hr className="border-rule sm:col-span-2" />
        <label className="block">
          {f.route}
          <input name="route" defaultValue={trip?.route ?? ""} className={input} />
        </label>
        <label className="block">
          {f.operator}
          <input name="operator" defaultValue={trip?.operator ?? ""} className={input} />
        </label>
        <label className="block">
          {f.vehicle}
          <input name="vehicle" defaultValue={trip?.vehicle ?? ""} className={input} />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            {f.seat}
            <select name="seat" defaultValue={trip?.seat ?? ""} className={input}>
              <option value="">{f.notGiven}</option>
              {SEATS.map((seat) => (
                <option key={seat} value={seat}>
                  {labels.seats[seat]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            {f.reason}
            <select name="reason" defaultValue={trip?.reason ?? ""} className={input}>
              <option value="">{f.notGiven}</option>
              {REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {labels.reasons[reason]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {missing && (
        <p role="alert" className="mt-4 text-danger">
          {f.needStop}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button className="rounded-md bg-led px-5 py-2.5 font-bold text-housing hover:brightness-110">{f.save}</button>
        <button type="button" onClick={onCancel} className="rounded-md border border-rule px-5 py-2.5">
          {f.cancel}
        </button>
        <p className="ml-auto text-sm text-muted">{f.searchCredit}</p>
      </div>
    </form>
  );
}
