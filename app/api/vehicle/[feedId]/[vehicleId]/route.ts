import { saveFeedBus } from "@/lib/buses";
import { mapFeedById, vehicleKey } from "@/lib/feeds/registry";
import { feedPositions } from "@/lib/feeds/vehicles";
import { vehicleMode } from "@/lib/feeds/routes";
import { vehiclePath } from "@/lib/map";

export async function GET(req: Request, ctx: RouteContext<"/api/vehicle/[feedId]/[vehicleId]">) {
  const { feedId, vehicleId } = await ctx.params;
  const url = new URL(req.url);
  const lang = url.searchParams.get("lang") === "sv" ? "sv" : "en";
  const feed = mapFeedById(feedId);
  if (!feed || feed.stableVehicleIds === false) return Response.json({ error: "This feed's vehicles have no pages" }, { status: 404 });

  const vp = (await feedPositions(feedId)).find((position) => vehicleKey(feed, position) === vehicleId);
  if (!vp) return Response.json({ error: "This vehicle is no longer in the live feed" }, { status: 404 });
  const id = await saveFeedBus(vp);
  if (id === null) return Response.json({ error: "This vehicle can't have a page" }, { status: 404 });
  return Response.redirect(new URL(vehiclePath(lang, vehicleMode(feed, vp.routeId), id), url), 303);
}
