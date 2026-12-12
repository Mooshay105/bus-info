"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { greatCircle, MODE_COLOURS, type Trip } from "@/lib/trips";
import type { Dictionary } from "../dictionaries";

/** Props for the map of every logged trip. */
interface TripMapProps {
  /** Trips to draw. */
  trips: Trip[];
  /** UI strings for the trip pages. */
  labels: Dictionary["trips"];
}

/** Map view: centre as a fraction of the world map's width and height, and the tile zoom level. */
interface View {
  /** Centre across the world, 0 at 180 degrees west and 1 at 180 degrees east. */
  x: number;
  /** Centre down the world, 0 at the top and 1 at the bottom. */
  y: number;
  /** Tile zoom level. */
  zoom: number;
}

/** Size of one map tile in pixels. */
const TILE = 256;

/** Furthest out the map zooms. */
const MIN_ZOOM = 1;

/** Furthest in the map zooms, the closest OpenStreetMap tiles go. */
const MAX_ZOOM = 17;

/** Room left around the trips when the map fits them, as a multiple of their size. */
const FIT_PADDING = 1.3;

/** Where the map starts when there are no trips: Europe, zoomed out. */
const EMPTY_VIEW: View = { x: 0.53, y: 0.3, zoom: 3 };

function project(lat: number, lon: number) {
  const clamped = Math.max(-85, Math.min(85, lat)) * (Math.PI / 180);
  return {
    x: (lon + 180) / 360,
    y: (1 - Math.log(Math.tan(clamped) + 1 / Math.cos(clamped)) / Math.PI) / 2,
  };
}

function fit(lines: { x: number; y: number }[][], width: number, height: number): View {
  const points = lines.flat();
  if (!points.length || !width || !height) return EMPTY_VIEW;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max((maxX - minX) / width, (maxY - minY) / height, 1e-9) * FIT_PADDING * TILE;
  const zoom = Math.max(MIN_ZOOM, Math.min(15, Math.floor(Math.log2(1 / span))));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, zoom };
}

export function TripMap({ trips, labels }: TripMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [moved, setMoved] = useState<{ from: View; view: View } | null>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  const lines = useMemo(
    () => trips.map((trip) => ({ trip, points: greatCircle(trip.from, trip.to).map((p) => project(p.lat, p.lon)) })),
    [trips],
  );
  const stops = useMemo(() => {
    const seen = new Map<string, { name: string; x: number; y: number }>();
    for (const trip of trips) {
      for (const stop of [trip.from, trip.to]) {
        seen.set(`${stop.name}|${stop.lat.toFixed(4)}|${stop.lon.toFixed(4)}`, { name: stop.name, ...project(stop.lat, stop.lon) });
      }
    }
    return [...seen.values()];
  }, [trips]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fitted = useMemo(() => fit(lines.map((l) => l.points), size.width, size.height), [lines, size.width, size.height]);
  const view = moved && moved.from === fitted ? moved.view : fitted;
  const setView = (change: (current: View) => View) =>
    setMoved((m) => ({ from: fitted, view: change(m && m.from === fitted ? m.view : fitted) }));

  const scale = TILE * 2 ** view.zoom;
  const left = view.x * scale - size.width / 2;
  const top = view.y * scale - size.height / 2;
  const count = 2 ** view.zoom;

  const tiles = [];
  if (size.width && size.height) {
    for (let ty = Math.max(0, Math.floor(top / TILE)); ty <= Math.min(count - 1, Math.floor((top + size.height) / TILE)); ty++) {
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.width) / TILE); tx++) {
        const wrapped = ((tx % count) + count) % count;
        tiles.push(
          <div
            key={`${tx}/${ty}`}
            className="absolute bg-cover"
            style={{
              left: tx * TILE - left,
              top: ty * TILE - top,
              width: TILE,
              height: TILE,
              backgroundImage: `url(https://tile.openstreetmap.org/${view.zoom}/${wrapped}/${ty}.png)`,
            }}
          />,
        );
      }
    }
  }

  const path = (points: { x: number; y: number }[]) =>
    points.map((p, i) => `${i ? "L" : "M"}${(p.x * scale - left).toFixed(1)} ${(p.y * scale - top).toFixed(1)}`).join(" ");

  const zoomBy = (step: number) => setView((v) => ({ ...v, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom + step)) }));

  return (
    <div className="relative overflow-hidden rounded-md border border-rule bg-[#aad3df] dark:bg-housing">
      <div
        ref={box}
        className="relative h-72 w-full sm:h-[400px] cursor-grab touch-none select-none active:cursor-grabbing"
        role="img"
        aria-label={labels.mapLabel}
        onPointerDown={(event) => {
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start || start.id !== event.pointerId) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          drag.current = { ...start, x: event.clientX, y: event.clientY };
          setView((v) => {
            const s = TILE * 2 ** v.zoom;
            return { ...v, x: v.x - dx / s, y: Math.max(0, Math.min(1, v.y - dy / s)) };
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div className="absolute inset-0 dark:brightness-90 dark:contrast-90 dark:hue-rotate-180 dark:invert">{tiles}</div>
        {size.width > 0 && (
          <svg className="absolute inset-0" width={size.width} height={size.height} aria-hidden="true">
            {lines.map(({ trip, points }) => (
              <path key={`${trip.id}-casing`} d={path(points)} fill="none" stroke="#ffffff" strokeOpacity={0.8} strokeWidth={5} strokeLinecap="round" />
            ))}
            {lines.map(({ trip, points }) => (
              <path key={trip.id} d={path(points)} fill="none" stroke={MODE_COLOURS[trip.mode]} strokeWidth={2.5} strokeLinecap="round" />
            ))}
            {stops.map((stop) => (
              <circle key={`${stop.name}-${stop.x}-${stop.y}`} cx={stop.x * scale - left} cy={stop.y * scale - top} r={4.5} fill="#1b1f24" stroke="#ffffff" strokeWidth={2}>
                <title>{stop.name}</title>
              </circle>
            ))}
          </svg>
        )}
      </div>
      <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-md border border-rule bg-surface shadow">
        <button type="button" onClick={() => zoomBy(1)} className="size-9 text-xl font-bold hover:bg-street" aria-label={labels.zoomIn}>
          +
        </button>
        <button type="button" onClick={() => zoomBy(-1)} className="size-9 border-t border-rule text-xl font-bold hover:bg-street" aria-label={labels.zoomOut}>
          −
        </button>
        <button type="button" onClick={() => setMoved(null)} className="size-9 border-t border-rule text-sm font-bold hover:bg-street" aria-label={labels.fit} title={labels.fit}>
          ⤢
        </button>
      </div>
      <p className="absolute bottom-0 right-0 bg-surface/85 px-2 py-0.5 text-xs text-muted">
        ©{" "}
        <a href="https://www.openstreetmap.org/copyright" className="underline" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>
      </p>
    </div>
  );
}
