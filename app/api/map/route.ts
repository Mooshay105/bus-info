import { busesForVehicles } from "@/lib/buses";
import { fleetNumber, mapFeedById, vehicleKey } from "@/lib/feeds/registry";
import { routeStyle } from "@/lib/feeds/routes";
import { vehiclesInBox } from "@/lib/feeds/vehicles";
import { LIVE_CACHE_CONTROL, MAX_MAP_VEHICLES, parseBox, type MapResponse, type MapVehicle } from "@/lib/map";
import type { VehiclePosition } from "@/lib/types";

type KnownBuses = Awaited<ReturnType<typeof busesForVehicles>>;

export async function GET(req: Request) {
  const box = parseBox(new URL(req.url).searchParams.get("bbox"));
  if (!box) return Response.json({ error: "Give bbox=west,south,east,north, at most a few degrees across" }, { status: 400 });

  const found = await vehiclesInBox(box);
  const shown = found.slice(0, MAX_MAP_VEHICLES);
  const byFeed = new Map<string, VehiclePosition[]>();
  for (const vp of shown) {
    const group = byFeed.get(vp.feedId);
    if (group) group.push(vp);
    else byFeed.set(vp.feedId, [vp]);
  }

  const vehicles: MapVehicle[] = [];
  await Promise.all(
    [...byFeed].map(async ([feedId, positions]) => {
      const feed = mapFeedById(feedId);
      const canHavePage = feed?.stableVehicleIds !== false;
      const keyed = positions.map((vp) => ({ vp, key: vehicleKey(feed, vp) ?? "" }));
      const known: KnownBuses = canHavePage
        ? await busesForVehicles(
            feedId,
            keyed.map(({ key }) => key),
          ).catch((error: unknown) => {
            console.error(`Map could not look up vehicle pages for ${feedId}`, error);
            return new Map();
          })
        : new Map();
      for (const { vp, key } of keyed) {
        const bus = known.get(key);
        const route = routeStyle(feed, vp.routeId);
        vehicles.push({
          id: `${feedId}:${key}`,
          feedId,
          lat: vp.lat,
          lon: vp.lon,
          mode: route?.mode ?? feed?.mode ?? "bus",
          route: route?.name ?? null,
          colour: route?.colour ?? null,
          textColour: route?.textColour ?? null,
          name: feed?.vehicleName
            ? feed.vehicleName(vp)
            : (bus?.fleet_number ?? fleetNumber(feed, vp)?.value ?? vp.plate ?? key),
          vehicleId: canHavePage && key ? key : null,
          operator: feed?.name ?? feedId,
          busId: bus?.id ?? null,
          speed: vp.speed,
          seen: vp.timestamp,
        });
      }
    }),
  );

  const body: MapResponse = { vehicles, total: found.length };
  return Response.json(body, { headers: { "Cache-Control": LIVE_CACHE_CONTROL } });
}
