import type { Metadata } from "next";
import { enabledFeeds, feedById } from "@/lib/feeds/registry";
import { MAP_PLACES } from "@/lib/map";
import { getDictionary, getLocale } from "../dictionaries";
import { BusMap } from "./bus-map";

export async function generateMetadata(): Promise<Metadata> {
  const dict = await getDictionary();
  return { title: dict.map.title, description: dict.map.intro };
}

export default async function MapPage() {
  const lang = await getLocale();
  const dict = await getDictionary(lang);
  const enabled = new Set(enabledFeeds().map((feed) => feed.id));
  const home = lang === "sv" ? "SE" : "GB";
  const places = MAP_PLACES.filter((place) => enabled.has(place.feedId));
  const first = places.findIndex((place) => feedById(place.feedId)?.country === home);
  if (first > 0) places.unshift(...places.splice(first, 1));
  return (
    <div className="pt-8">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{dict.map.title}</h1>
      <p className="mt-3 max-w-[60ch] text-lg">{dict.map.intro}</p>
      <BusMap
        apiKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY || undefined}
        lang={lang}
        places={places}
        labels={dict.map}
      />
    </div>
  );
}
