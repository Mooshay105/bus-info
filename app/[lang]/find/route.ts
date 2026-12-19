import { hasLocale } from "../dictionaries";
import { searchBuses } from "@/lib/search";
import { busPath } from "@/lib/feeds/routes";

export async function GET(req: Request, ctx: RouteContext<"/[lang]/find">) {
  const { lang } = await ctx.params;
  const locale = hasLocale(lang) ? lang : "en";
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const buses = q ? await searchBuses(q) : [];
  const to = buses.length === 1 ? busPath(locale, buses[0]) : `/${locale}/search?q=${encodeURIComponent(q)}`;
  return Response.redirect(new URL(to, url), 303);
}
