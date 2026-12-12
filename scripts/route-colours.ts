import { inflateRawSync } from "node:zlib";
import { parseCsv } from "../lib/csv";
import { mapFeedById, routeName } from "../lib/feeds/registry";
import type { RouteTable } from "../lib/feeds/routes";
import { modeFromRouteType, readableText } from "../lib/map";

const USAGE = `Usage: bun scripts/route-colours.ts [feed id ...]

Reads routes.txt from each operator's static GTFS timetable and writes the
official route numbers, colours and vehicle types to data/route-colours.json. Only the parts
of each zip that hold routes.txt are downloaded. Feeds that fail keep their
current entries.

Feeds with a timetable source: ${Object.keys(sourcesFor()).join(", ")}`;

const OUTPUT = new URL("../data/route-colours.json", import.meta.url);

const USER_AGENT = "buss-info/0.1";

interface Source {
  url: string;
  headers?: Record<string, string>;
  inner?: string;
}

interface Reader {
  size: number;
  read(start: number, end: number): Promise<Uint8Array>;
}

function sourcesFor(key: (env: string) => string = () => ""): Record<string, Source> {
  const nsw = (path: string): Source => ({
    url: `https://api.transport.nsw.gov.au/${path}`,
    headers: { Authorization: `apikey ${key("TFNSW_KEY")}` },
  });
  return {
    "au-tfnsw": nsw("v1/gtfs/schedule/buses"),
    "au-tfnsw-trains": nsw("v1/gtfs/schedule/sydneytrains"),
    "au-tfnsw-metro": nsw("v2/gtfs/schedule/metro"),
    "au-tfnsw-lightrail-cbd": nsw("v1/gtfs/schedule/lightrail/cbdandsoutheast"),
    "au-tfnsw-lightrail-innerwest": nsw("v1/gtfs/schedule/lightrail/innerwest"),
    "au-tfnsw-lightrail-newcastle": nsw("v1/gtfs/schedule/lightrail/newcastle"),
    "au-tfnsw-ferries": nsw("v1/gtfs/schedule/ferries/sydneyferries"),
    "au-tfnsw-nswtrains": nsw("v1/gtfs/schedule/nswtrains"),
    "au-translink": { url: "https://gtfsrt.api.translink.com.au/GTFS/SEQ_GTFS.zip" },
    "au-ptv": { url: "https://data.ptv.vic.gov.au/downloads/gtfs.zip", inner: "4/google_transit.zip" },
    "au-ptv-train": { url: "https://data.ptv.vic.gov.au/downloads/gtfs.zip", inner: "2/google_transit.zip" },
    "au-ptv-tram": { url: "https://data.ptv.vic.gov.au/downloads/gtfs.zip", inner: "3/google_transit.zip" },
    "nz-at": { url: "https://gtfs.at.govt.nz/gtfs.zip" },
    "nz-metlink": { url: "https://static.opendata.metlink.org.nz/v1/gtfs/full.zip" },
    "nz-metro-chc": {
      url: "https://apis.metroinfo.co.nz/rti/gtfs/v1/gtfs.zip",
      headers: { "Ocp-Apim-Subscription-Key": key("METRO_CHC_KEY") },
    },
  };
}

function memoryReader(bytes: Uint8Array): Reader {
  return { size: bytes.length, read: async (start, end) => bytes.subarray(start, end) };
}

async function httpReader(url: string, headers: Record<string, string> = {}): Promise<Reader> {
  const probe = await fetch(url, { headers: { ...headers, "User-Agent": USER_AGENT, "Accept-Encoding": "identity", Range: "bytes=0-0" } });
  if (!probe.ok) throw new Error(`HTTP ${probe.status}`);
  const range = probe.headers.get("content-range");
  if (probe.status !== 206 || !range) return memoryReader(new Uint8Array(await probe.arrayBuffer()));
  await probe.body?.cancel();
  return {
    size: Number(range.split("/")[1]),
    read: async (start, end) => {
      const res = await fetch(url, { headers: { ...headers, "User-Agent": USER_AGENT, "Accept-Encoding": "identity", Range: `bytes=${start}-${end - 1}` } });
      if (res.status !== 206) throw new Error(`Range request failed with HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

async function zipEntry(reader: Reader, wanted: (name: string) => boolean): Promise<Uint8Array> {
  const tailStart = Math.max(0, reader.size - 65_557);
  const tail = await reader.read(tailStart, reader.size);
  const tv = view(tail);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file");
  const count = tv.getUint16(eocd + 10, true);
  const dirSize = tv.getUint32(eocd + 12, true);
  const dirOffset = tv.getUint32(eocd + 16, true);
  if (dirOffset === 0xffffffff) throw new Error("ZIP64 files are not supported");
  const dir = await reader.read(dirOffset, dirOffset + dirSize);
  const dv = view(dir);
  const names: string[] = [];
  for (let i = 0, p = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("Broken zip directory");
    const method = dv.getUint16(p + 10, true);
    const compressed = dv.getUint32(p + 20, true);
    const nameLength = dv.getUint16(p + 28, true);
    const extraLength = dv.getUint16(p + 30, true);
    const commentLength = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(dir.subarray(p + 46, p + 46 + nameLength));
    names.push(name);
    p += 46 + nameLength + extraLength + commentLength;
    if (!wanted(name)) continue;
    const header = view(await reader.read(local, local + 30));
    const start = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const data = await reader.read(start, start + compressed);
    if (method === 0) return data;
    if (method === 8) return new Uint8Array(inflateRawSync(data));
    throw new Error(`Unsupported zip compression method ${method}`);
  }
  throw new Error(`No matching file in zip, which holds ${names.slice(0, 10).join(", ")}`);
}

function hexColour(value: string | undefined): string | null {
  const hex = value?.trim().replace(/^#/, "").toUpperCase() ?? "";
  return /^[0-9A-F]{6}$/.test(hex) ? hex : null;
}

async function routesFor(feedId: string, source: Source): Promise<RouteTable> {
  const feed = mapFeedById(feedId);
  let reader = await httpReader(source.url, source.headers);
  if (source.inner) reader = memoryReader(await zipEntry(reader, (name) => name === source.inner));
  const text = new TextDecoder().decode(await zipEntry(reader, (name) => name === "routes.txt" || name.endsWith("/routes.txt")));
  const table: RouteTable = {};
  const byShortName: RouteTable = {};
  for (const { values } of parseCsv(text.replace(/^﻿/, ""))) {
    const mode = modeFromRouteType(Number(values.route_type ?? 3));
    const key = routeName(feed, values.route_id ?? null);
    if (!key) continue;
    const name = values.route_short_name?.trim() || values.route_long_name?.trim() || key;
    const colour = hexColour(values.route_color);
    const official = colour && colour !== "FFFFFF" ? colour : null;
    const textColour = official ? (hexColour(values.route_text_color) ?? readableText(`#${official}`, null).slice(1)) : null;
    if (!official && name === key && mode === "bus") continue;
    table[key] = [name, official, textColour, mode];
    byShortName[name] ??= [name, official, textColour, mode];
  }
  for (const [name, entry] of Object.entries(byShortName)) table[name] ??= entry;
  return table;
}

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE);
  process.exit(0);
}
const sources = sourcesFor((env) => process.env[env] ?? "");
const unknown = args.filter((id) => !sources[id]);
if (unknown.length) {
  console.error(`No timetable source for ${unknown.join(", ")}.\n\n${USAGE}`);
  process.exit(1);
}

const file = Bun.file(OUTPUT);
const current: Record<string, RouteTable> = (await file.exists()) ? await file.json() : {};
const result: Record<string, RouteTable> = { ...current };
let failed = 0;
for (const feedId of args.length ? args : Object.keys(sources)) {
  const keyEnv = mapFeedById(feedId)?.keyEnv;
  if (keyEnv && !process.env[keyEnv]) {
    console.log(`${feedId}: skipped, ${keyEnv} is not set`);
    continue;
  }
  try {
    const table = await routesFor(feedId, sources[feedId]);
    const entries = Object.values(table);
    result[feedId] = table;
    console.log(`${feedId}: ${entries.length} routes, ${entries.filter(([, colour]) => colour).length} with an official colour`);
  } catch (error) {
    failed++;
    console.error(`${feedId}: failed, ${error instanceof Error ? error.message : String(error)}`);
  }
}

const sorted = Object.fromEntries(
  Object.keys(result)
    .sort()
    .map((feedId) => [feedId, Object.fromEntries(Object.entries(result[feedId]).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })))]),
);
await Bun.write(OUTPUT, `${JSON.stringify(sorted, null, 1)}\n`);
console.log(`Wrote ${OUTPUT.pathname}`);
if (failed) process.exit(1);
