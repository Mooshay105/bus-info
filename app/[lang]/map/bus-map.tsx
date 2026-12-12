"use client";

import { useEffect, useRef, useState } from "react";
import { relativeTime } from "@/lib/age";
import { loadGoogleMaps, onGoogleMapsAuthFailure, type DataFeature, type GoogleMap } from "@/lib/google-maps";
import {
  MAP_LABEL_ZOOM,
  MAP_MIN_ZOOM,
  MAX_BOX_DEGREES,
  MODE_SHAPES,
  MODES,
  NO_COLOUR,
  NO_TEXT_COLOUR,
  type MapPlace,
  type MapResponse,
  type MapVehicle,
} from "@/lib/map";
import type { Dictionary } from "../dictionaries";

/** Props for the live map of every bus, train, tram and ferry. */
interface BusMapProps {
  /** Google Maps JavaScript API key, if configured. */
  apiKey: string | undefined;
  /** UI language, for map labels and relative times. */
  lang: string;
  /** Places to offer in the jump menu; the first is where the map starts. */
  places: MapPlace[];
  /** UI strings for the map. */
  labels: Dictionary["map"];
}

/** What the map is doing, shown under it. */
type Status =
  | { kind: "loading" }
  | { kind: "zoom" }
  | { kind: "ready"; shown: number; total: number }
  | { kind: "error" }
  | { kind: "failed" };

const POLL_MS = 30_000;

const START_ZOOM = 13;

function toGeoJson(vehicles: MapVehicle[]) {
  return {
    type: "FeatureCollection",
    features: vehicles.map((v) => ({
      type: "Feature",
      id: v.id,
      geometry: { type: "Point", coordinates: [v.lon, v.lat] },
      properties: { vehicle: v },
    })),
  };
}

function popup(feature: DataFeature, lang: string, labels: Dictionary["map"]): HTMLElement {
  const v = feature.getProperty("vehicle") as MapVehicle;
  const box = document.createElement("div");
  box.style.cssText = "color:#1b1f24;font:14px/1.45 var(--font-atkinson),system-ui,sans-serif;min-width:11rem";
  const line = (text: string, style = "") => {
    const p = document.createElement("p");
    p.textContent = text;
    p.style.cssText = `margin:0;${style}`;
    box.append(p);
  };
  const mode = labels.modes[v.mode];
  line(v.name ? `${mode} ${v.name}` : mode, "font-weight:700;font-size:18px");
  line(v.operator, "color:#5f6b76");
  if (v.route) {
    const badge = document.createElement("p");
    badge.textContent = labels.route.replace("{route}", v.route);
    badge.style.cssText = `display:inline-block;margin:6px 0 2px;padding:2px 8px;border-radius:4px;font-weight:700;background:${v.colour ?? NO_COLOUR};color:${v.textColour ?? NO_TEXT_COLOUR}`;
    box.append(badge);
  } else {
    line(labels.noRoute, "margin-top:6px;font-weight:700");
  }
  const extra = [
    v.seen ? labels.seen.replace("{time}", relativeTime(v.seen, lang)) : "",
    v.speed != null ? labels.speed.replace("{kmh}", String(Math.round(v.speed * 3.6))) : "",
  ].filter(Boolean);
  if (extra.length) line(extra.join(" · "));
  if (v.busId || v.vehicleId) {
    const link = document.createElement("a");
    link.href = v.busId
      ? `/${lang}/bus/${v.busId}`
      : `/api/vehicle/${encodeURIComponent(v.feedId)}/${encodeURIComponent(v.vehicleId ?? "")}?lang=${lang}`;
    link.textContent = labels.details[v.mode];
    link.style.cssText = "display:block;margin-top:8px;color:#1d5ba6;text-decoration:underline;font-weight:700";
    box.append(link);
  }
  return box;
}

export function BusMap({ apiKey, lang, places, labels }: BusMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GoogleMap | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const start = places[0];

  useEffect(() => {
    const container = element.current;
    if (!apiKey || !container || !start) return;
    let active = true;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const cleanups: (() => void)[] = [];
    onGoogleMapsAuthFailure(() => setStatus({ kind: "failed" }));

    loadGoogleMaps(apiKey, lang).then(
      (google) => {
        if (!active) return;
        const map = new google.Map(container, {
          center: { lat: start.lat, lng: start.lon },
          zoom: START_ZOOM,
          clickableIcons: false,
          streetViewControl: false,
          mapTypeControl: false,
        });
        mapRef.current = map;
        const info = new google.InfoWindow();

        map.data.setStyle((feature) => {
          const v = feature.getProperty("vehicle") as MapVehicle;
          const close = (map.getZoom() ?? 0) >= MAP_LABEL_ZOOM;
          const label = close && v.route && v.route.length <= 4 ? v.route : null;
          const text = v.textColour ?? NO_TEXT_COLOUR;
          const mode = labels.modes[v.mode];
          return {
            title: [v.name ? `${mode} ${v.name}` : mode, v.route ? labels.route.replace("{route}", v.route) : ""].filter(Boolean).join(" · "),
            icon: {
              path: MODE_SHAPES[v.mode] ?? google.SymbolPath.CIRCLE,
              scale: close ? 12 : 6,
              fillColor: v.colour ?? NO_COLOUR,
              fillOpacity: 1,
              strokeColor: text,
              strokeWeight: close ? 2 : 1.5,
            },
            label: label ? { text: label, color: text, fontSize: "11px", fontWeight: "700" } : undefined,
            zIndex: v.mode === "bus" ? 1 : 2,
          };
        });

        const clicks = map.data.addListener("click", (event) => {
          info.setContent(popup(event.feature, lang, labels));
          info.setPosition(event.latLng);
          info.open({ map });
        });
        const mapClicks = map.addListener("click", () => info.close());
        cleanups.push(() => clicks.remove(), () => mapClicks.remove());

        const show = (vehicles: MapVehicle[]) => {
          const old: DataFeature[] = [];
          map.data.forEach((feature) => old.push(feature));
          for (const feature of old) map.data.remove(feature);
          map.data.addGeoJson(toGeoJson(vehicles));
        };

        const refresh = async () => {
          const bounds = map.getBounds();
          if (!bounds) return;
          controller?.abort();
          const ne = bounds.getNorthEast();
          const sw = bounds.getSouthWest();
          const box = [sw.lng(), sw.lat(), ne.lng(), ne.lat()];
          if ((map.getZoom() ?? 0) < MAP_MIN_ZOOM || box[2] - box[0] > MAX_BOX_DEGREES || box[3] - box[1] > MAX_BOX_DEGREES || box[0] >= box[2]) {
            show([]);
            setStatus({ kind: "zoom" });
            return;
          }
          controller = new AbortController();
          try {
            const res = await fetch(`/api/map?bbox=${box.map((n) => n.toFixed(4)).join(",")}`, {
              cache: "no-store",
              signal: controller.signal,
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const body = (await res.json()) as MapResponse;
            if (!active) return;
            show(body.vehicles);
            setStatus({ kind: "ready", shown: body.vehicles.length, total: body.total });
          } catch (error) {
            if (active && !(error instanceof DOMException && error.name === "AbortError")) setStatus({ kind: "error" });
          }
        };

        const idle = map.addListener("idle", refresh);
        cleanups.push(() => idle.remove());
        timer = setInterval(() => {
          if (document.visibilityState === "visible") refresh();
        }, POLL_MS);
      },
      () => {
        if (active) setStatus({ kind: "failed" });
      },
    );

    return () => {
      active = false;
      controller?.abort();
      clearInterval(timer);
      for (const cleanup of cleanups) cleanup();
      mapRef.current = null;
    };
  }, [apiKey, lang, labels, start]);

  const jump = (lat: number, lon: number, zoom: number) => {
    mapRef.current?.setCenter({ lat, lng: lon });
    mapRef.current?.setZoom(zoom);
  };

  const nearMe = () => {
    navigator.geolocation?.getCurrentPosition((pos) => jump(pos.coords.latitude, pos.coords.longitude, 15));
  };

  if (!apiKey || !start) return <p className="mt-6 rounded-md border border-dashed border-rule p-6 text-muted">{labels.noKey}</p>;

  const message =
    status.kind === "loading"
      ? labels.loading
      : status.kind === "zoom"
        ? labels.zoomIn
        : status.kind === "error"
          ? labels.error
          : status.kind === "failed"
            ? labels.noMap
            : status.shown < status.total
              ? labels.countCapped.replace("{n}", String(status.shown)).replace("{total}", String(status.total))
              : status.total === 1
                ? labels.countOne
                : labels.count.replace("{n}", String(status.total));

  return (
    <div className="mt-6">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className="text-muted">{labels.jumpTo}</span>
          <select
            className="rounded-md border border-rule bg-surface px-3 py-2"
            defaultValue={start.name}
            onChange={(event) => {
              const place = places.find((p) => p.name === event.target.value);
              if (place) jump(place.lat, place.lon, START_ZOOM);
            }}
          >
            {places.map((place) => (
              <option key={place.name} value={place.name}>
                {place.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={nearMe} className="rounded-md border border-ink px-4 py-2">
          {labels.nearMe}
        </button>
        <p role="status" className={`ml-auto text-sm ${status.kind === "error" || status.kind === "failed" ? "text-danger" : "text-muted"}`}>
          {message}
        </p>
      </div>
      <div ref={element} className="h-[70vh] min-h-96 w-full rounded-md border border-rule bg-surface" />
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
        {MODES.map((mode) => (
          <li key={mode} className="flex items-center gap-2">
            <svg viewBox="-1.6 -1.6 3.2 3.2" className="size-4" aria-hidden="true">
              {MODE_SHAPES[mode] ? (
                <path d={MODE_SHAPES[mode]} fill="currentColor" />
              ) : (
                <circle r="1.1" fill="currentColor" />
              )}
            </svg>
            {labels.modes[mode]}
          </li>
        ))}
        <li className="flex items-center gap-2">
          <span className="inline-block size-3 rounded-full" style={{ background: NO_COLOUR }} aria-hidden="true" />
          {labels.noColour}
        </li>
      </ul>
    </div>
  );
}
