"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  loadGoogleMaps,
  onGoogleMapsAuthFailure,
  type DataFeature,
  type GoogleMap,
  type GoogleMapsApi,
  type Polyline,
} from "@/lib/google-maps";
import { DEFAULT_DEPARTURE, decodePolyline } from "@/lib/trip-routes";
import { MODE_COLOURS, weekday, type Trip, type TripStop } from "@/lib/trips";
import type { Dictionary } from "../dictionaries";

/** Props for the map of every logged trip. */
interface TripMapProps {
  /** Google Maps JavaScript API key, if configured. */
  apiKey: string | undefined;
  /** UI language, for map labels and controls. */
  lang: string;
  /** Trips to draw. */
  trips: Trip[];
  /** UI strings for the trip pages. */
  labels: Dictionary["trips"];
}

/** Where the map starts when there are no trips: Northern Europe, zoomed out. */
const DEFAULT_CENTER = { lat: 58, lng: 11 };

/** Zoom level when there are no trips. */
const DEFAULT_ZOOM = 4;

/** Zoom level when all logged stops are at the same point. */
const SINGLE_POINT_ZOOM = 13;

/** Pixel margin left around the trips when fitting the map bounds. */
const FIT_PADDING = 48;

/** localStorage key the published route shapes of logged trips are cached under, as encoded polylines by route key. */
const ROUTES_STORAGE_KEY = "bus-info:trip-routes:v1";

/** Most route shapes looked up at once. */
const ROUTE_FETCHES = 2;

function routeKey(trip: Trip): string {
  const place = (stop: TripStop) => `${stop.lat.toFixed(4)},${stop.lon.toFixed(4)}`;
  return [trip.mode, trip.route?.trim().toLowerCase() ?? "", place(trip.from), place(trip.to)].join("|");
}

function routeUrl(trip: Trip): string {
  const params = new URLSearchParams({
    mode: trip.mode,
    from: `${trip.from.lat.toFixed(4)},${trip.from.lon.toFixed(4)}`,
    to: `${trip.to.lat.toFixed(4)},${trip.to.lon.toFixed(4)}`,
    day: String(weekday(trip.date)),
    time: trip.departure ?? DEFAULT_DEPARTURE,
  });
  if (trip.route?.trim()) params.set("route", trip.route.trim());
  return `/api/trip-route?${params}`;
}

function readRoutes(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(ROUTES_STORAGE_KEY) ?? "{}") as unknown;
    return saved && typeof saved === "object" ? (saved as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveRoutes(routes: Record<string, string>, keep: Set<string>) {
  try {
    localStorage.setItem(ROUTES_STORAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(routes).filter(([key]) => keep.has(key)))));
  } catch {
    return;
  }
}

function stopGeoJson(stops: TripStop[]) {
  return {
    type: "FeatureCollection",
    features: stops.map((stop, index) => ({
      type: "Feature",
      id: `${index}-${stop.name}`,
      geometry: { type: "Point", coordinates: [stop.lon, stop.lat] },
      properties: { name: stop.name },
    })),
  };
}

function stopPopup(name: string): HTMLElement {
  const box = document.createElement("div");
  box.textContent = name;
  box.style.cssText = "color:#1b1f24;font:700 14px/1.4 var(--font-atkinson),system-ui,sans-serif";
  return box;
}

export function TripMap({ apiKey, lang, trips, labels }: TripMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GoogleMap | null>(null);
  const apiRef = useRef<GoogleMapsApi | null>(null);
  const linesRef = useRef<Polyline[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [routes, setRoutes] = useState<Record<string, string>>(() => (typeof window === "undefined" ? {} : readRoutes()));
  const triedRef = useRef(new Set<string>());

  const stops = useMemo(() => {
    const seen = new Map<string, TripStop>();
    for (const trip of trips) {
      for (const stop of [trip.from, trip.to]) {
        seen.set(`${stop.name}|${stop.lat.toFixed(4)}|${stop.lon.toFixed(4)}`, stop);
      }
    }
    return [...seen.values()];
  }, [trips]);

  const fitStops = useCallback((list: TripStop[]) => {
    const map = mapRef.current;
    const google = apiRef.current;
    if (!map || !google) return;
    if (!list.length) {
      map.setCenter(DEFAULT_CENTER);
      map.setZoom(DEFAULT_ZOOM);
      return;
    }
    const bounds = new google.LatLngBounds();
    for (const stop of list) bounds.extend({ lat: stop.lat, lng: stop.lon });
    const ne = bounds.getNorthEast();
    const sw = bounds.getSouthWest();
    if (Math.abs(ne.lat() - sw.lat()) < 1e-6 && Math.abs(ne.lng() - sw.lng()) < 1e-6) {
      map.setCenter({ lat: list[0].lat, lng: list[0].lon });
      map.setZoom(SINGLE_POINT_ZOOM);
      return;
    }
    map.fitBounds(bounds, FIT_PADDING);
  }, []);

  useEffect(() => {
    const container = element.current;
    if (!apiKey || !container) return;
    let active = true;
    const cleanups: (() => void)[] = [];
    onGoogleMapsAuthFailure(() => {
      if (active) setFailed(true);
    });

    loadGoogleMaps(apiKey, lang).then(
      (google) => {
        if (!active) return;
        const map = new google.Map(container, {
          center: DEFAULT_CENTER,
          zoom: DEFAULT_ZOOM,
          clickableIcons: false,
          streetViewControl: false,
          mapTypeControl: false,
        });
        apiRef.current = google;
        mapRef.current = map;

        const info = new google.InfoWindow();
        map.data.setStyle((feature) => ({
          title: String(feature.getProperty("name") ?? ""),
          icon: {
            path: google.SymbolPath.CIRCLE,
            scale: 5,
            fillColor: "#1b1f24",
            fillOpacity: 1,
            strokeColor: "#ffffff",
            strokeWeight: 2,
          },
          zIndex: 3,
        }));

        const stopClicks = map.data.addListener("click", (event) => {
          const name = String(event.feature.getProperty("name") ?? "");
          if (!name) return;
          info.setContent(stopPopup(name));
          info.setPosition(event.latLng);
          info.open({ map });
        });
        const mapClicks = map.addListener("click", () => info.close());
        cleanups.push(() => stopClicks.remove(), () => mapClicks.remove());
        setReady(true);
      },
      () => {
        if (active) setFailed(true);
      },
    );

    return () => {
      active = false;
      for (const line of linesRef.current) line.setMap(null);
      linesRef.current = [];
      for (const cleanup of cleanups) cleanup();
      mapRef.current = null;
      apiRef.current = null;
      setReady(false);
    };
  }, [apiKey, lang]);

  const routesRef = useRef(routes);
  const keepRef = useRef(new Set<string>());
  useEffect(() => {
    routesRef.current = routes;
    keepRef.current = new Set(trips.map(routeKey));
  }, [routes, trips]);

  useEffect(() => {
    const tried = triedRef.current;
    const queue: [string, string][] = [];
    for (const trip of trips) {
      const key = routeKey(trip);
      if (routesRef.current[key] || tried.has(key)) continue;
      tried.add(key);
      queue.push([key, routeUrl(trip)]);
    }
    if (!queue.length) return;
    let active = true;
    const work = async () => {
      for (let next = queue.shift(); next && active; next = queue.shift()) {
        const [key, url] = next;
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const { path } = (await res.json()) as { path: string | null };
          if (!path) continue;
          setRoutes((current) => {
            const updated = { ...current, [key]: path };
            saveRoutes(updated, keepRef.current);
            return updated;
          });
        } catch {
          tried.delete(key);
        }
      }
    };
    for (let i = 0; i < ROUTE_FETCHES; i++) work();
    return () => {
      active = false;
      for (const [key] of queue) tried.delete(key);
    };
  }, [trips]);

  useEffect(() => {
    if (ready) fitStops(stops);
  }, [ready, stops, fitStops]);

  useEffect(() => {
    const map = mapRef.current;
    const google = apiRef.current;
    if (!ready || !map || !google) return;

    for (const line of linesRef.current) line.setMap(null);
    const nextLines: Polyline[] = [];
    for (const trip of trips) {
      const shape = routes[routeKey(trip)];
      const path = shape
        ? decodePolyline(shape).map(([lat, lng]) => ({ lat, lng }))
        : [
            { lat: trip.from.lat, lng: trip.from.lon },
            { lat: trip.to.lat, lng: trip.to.lon },
          ];
      nextLines.push(
        new google.Polyline({
          path,
          geodesic: !shape,
          strokeColor: "#ffffff",
          strokeOpacity: 0.8,
          strokeWeight: 5,
          zIndex: 1,
          clickable: false,
          map,
        }),
      );
      nextLines.push(
        new google.Polyline({
          path,
          geodesic: !shape,
          strokeColor: MODE_COLOURS[trip.mode],
          strokeOpacity: 1,
          strokeWeight: 2.5,
          zIndex: 2,
          clickable: false,
          map,
        }),
      );
    }
    linesRef.current = nextLines;

    const old: DataFeature[] = [];
    map.data.forEach((feature) => old.push(feature));
    for (const feature of old) map.data.remove(feature);
    map.data.addGeoJson(stopGeoJson(stops));
  }, [ready, trips, stops, routes]);

  if (!apiKey) return <p className="rounded-md border border-dashed border-rule p-6 text-muted">{labels.noKey}</p>;

  return (
    <div className="relative">
      <div
        ref={element}
        role="region"
        aria-label={labels.mapLabel}
        className="h-72 w-full rounded-md border border-rule bg-surface sm:h-[400px]"
      />
      {trips.length > 0 && !failed && (
        <button
          type="button"
          onClick={() => fitStops(stops)}
          className="absolute left-3 top-3 rounded-md border border-rule bg-surface px-3 py-1.5 text-sm font-bold shadow hover:bg-street"
        >
          {labels.fit}
        </button>
      )}
      {trips.length > 0 && !failed && (
        <p className="mt-2 text-sm text-muted">
          {labels.routeCredit.split("{source}")[0]}
          <a href="https://transitous.org" target="_blank" rel="noreferrer" className="underline">
            Transitous
          </a>
          {labels.routeCredit.split("{source}")[1]}
        </p>
      )}
      {failed && (
        <p role="status" className="mt-2 text-sm text-danger">
          {labels.noMap}
        </p>
      )}
    </div>
  );
}
