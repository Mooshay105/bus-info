"use client";

import { useEffect, useRef, useState } from "react";
import { relativeTime } from "@/lib/age";
import { loadGoogleMaps, onGoogleMapsAuthFailure, type DataFeature, type GoogleMap, type MapsEventListener } from "@/lib/google-maps";
import { MAP_LABEL_ZOOM, NO_TEXT_COLOUR, vehicleIcon, type Mode } from "@/lib/map";
import type { Sighting } from "@/lib/types";

/** Props for the polling map of one vehicle. */
interface LiveMapProps {
  /** Bus id used for the location API. */
  busId: number;
  /** Position known when the page rendered. */
  initial: Sighting | null;
  /** Google Maps JavaScript API key, if configured. */
  apiKey: string | undefined;
  /** UI language, for map labels and relative times. */
  lang: string;
  /** UI strings for this component. */
  labels: { lastSeen: string; onRoute: string; noLocation: string; openMap: string; noMap: string; modes: Record<Mode, string> };
}

const POLL_MS = 30_000;

const ZOOM = 15;

export function LiveMap({ busId, initial, apiKey, lang, labels }: LiveMapProps) {
  const [seen, setSeen] = useState(initial);
  const [, setTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GoogleMap | null>(null);
  const seenRef = useRef(seen);
  const hasPosition = seen !== null;

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/location/${busId}`, { cache: "no-store" });
        if (res.ok && active) setSeen(((await res.json()) as { lastSeen: Sighting | null }).lastSeen);
      } catch {
        return;
      }
      if (active) setTick((t) => t + 1);
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [busId]);

  useEffect(() => {
    const container = element.current;
    if (!apiKey || !container || !hasPosition) return;
    let active = true;
    let zoom: MapsEventListener | undefined;
    onGoogleMapsAuthFailure(() => setFailed(true));
    loadGoogleMaps(apiKey, lang).then(
      (google) => {
        const start = seenRef.current;
        if (!active || !start) return;
        const map = new google.Map(container, {
          center: { lat: start.lat, lng: start.lon },
          zoom: ZOOM,
          clickableIcons: false,
          streetViewControl: false,
          mapTypeControl: false,
        });
        map.data.setStyle((feature) => {
          const v = feature.getProperty("vehicle") as Sighting;
          const close = (map.getZoom() ?? 0) >= MAP_LABEL_ZOOM;
          const label = close && v.route_id && v.route_id.length <= 4 ? v.route_id : null;
          return {
            title: labels.modes[v.mode],
            icon: vehicleIcon(v.mode, v.colour, v.textColour, close, google.SymbolPath.CIRCLE),
            label: label ? { text: label, color: v.textColour ?? NO_TEXT_COLOUR, fontSize: "11px", fontWeight: "700" } : undefined,
          };
        });
        mapRef.current = map;
        place(map, start, false);
        zoom = map.addListener("zoom_changed", () => {
          if (seenRef.current) place(map, seenRef.current, false);
        });
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
      zoom?.remove();
      mapRef.current = null;
    };
  }, [apiKey, lang, labels.modes, hasPosition]);

  useEffect(() => {
    const previous = seenRef.current;
    seenRef.current = seen;
    if (seen && mapRef.current) place(mapRef.current, seen, !previous || previous.lat !== seen.lat || previous.lon !== seen.lon);
  }, [seen]);

  if (!seen) return <p className="rounded-md border border-dashed border-rule p-6 text-muted">{labels.noLocation}</p>;

  const where = `${seen.lat.toFixed(5)},${seen.lon.toFixed(5)}`;
  return (
    <figure>
      {apiKey && !failed ? (
        <div ref={element} className="aspect-[4/3] w-full rounded-md border border-rule bg-surface" />
      ) : apiKey ? (
        <p className="rounded-md border border-dashed border-rule p-6 text-muted">{labels.noMap}</p>
      ) : null}
      <figcaption className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
        <span>
          {labels.lastSeen.replace("{time}", relativeTime(seen.seen_at, lang))}
          {seen.route_id ? ` ${labels.onRoute.replace("{route}", seen.route_id)}` : ""}
        </span>
        <a href={`https://www.google.com/maps?q=${where}`} className="text-stop underline" target="_blank" rel="noreferrer">
          {labels.openMap}
        </a>
      </figcaption>
    </figure>
  );
}

function place(map: GoogleMap, seen: Sighting, follow: boolean): void {
  const old: DataFeature[] = [];
  map.data.forEach((feature) => old.push(feature));
  for (const feature of old) map.data.remove(feature);
  map.data.addGeoJson({
    type: "Feature",
    geometry: { type: "Point", coordinates: [seen.lon, seen.lat] },
    properties: { vehicle: seen },
  });
  if (follow) map.setCenter({ lat: seen.lat, lng: seen.lon });
}
