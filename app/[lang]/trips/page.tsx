import type { Metadata } from "next";
import { getDictionary, getLocale } from "../dictionaries";
import { TripLog } from "./trip-log";

export async function generateMetadata(): Promise<Metadata> {
  const dict = await getDictionary();
  return { title: dict.trips.title, description: dict.trips.intro };
}

export default async function TripsPage() {
  const lang = await getLocale();
  const dict = await getDictionary(lang);
  return (
    <div className="pt-8">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{dict.trips.title}</h1>
      <p className="mt-3 max-w-[60ch] text-lg">{dict.trips.intro}</p>
      <TripLog
        apiKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY || undefined}
        lang={lang}
        labels={dict.trips}
        modes={dict.map.modes}
      />
    </div>
  );
}
