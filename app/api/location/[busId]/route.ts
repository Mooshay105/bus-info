import { locateBus } from "@/lib/cached";
import { mapFeedById } from "@/lib/feeds/registry";
import { sighting } from "@/lib/feeds/routes";
import { LIVE_CACHE_CONTROL } from "@/lib/map";

export async function GET(_req: Request, ctx: RouteContext<"/api/location/[busId]">) {
  const id = Number((await ctx.params).busId);
  const found = Number.isSafeInteger(id) && id > 0 ? await locateBus(id) : null;
  if (!found) return Response.json({ error: "Bus not found" }, { status: 404 });
  const lastSeen = found.lastSeen ? sighting(mapFeedById(found.feedId), found.lastSeen) : null;
  return Response.json({ lastSeen }, { headers: { "Cache-Control": LIVE_CACHE_CONTROL } });
}
