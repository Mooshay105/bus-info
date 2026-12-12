import { hasLocale } from "../dictionaries";
import { searchBuses } from "@/lib/search";

export async function GET(req: Request, ctx: RouteContext<"/[lang]/find">) {
  const { lang } = await ctx.params;
  const locale = hasLocale(lang) ? lang : "en";
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const buses = q ? await searchBuses(q) : [];
  const to = buses.length === 1 ? `/${locale}/bus/${buses[0].id}` : `/${locale}/search?q=${encodeURIComponent(q)}`;
  return Response.redirect(new URL(to, url), 303);
}
