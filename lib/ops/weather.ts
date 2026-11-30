import "server-only";
import { unstable_cache } from "next/cache";

// The forecast for a shop, from the ZIP in its address: Zippopotam (ZIP to place) and Open-Meteo (the forecast).
// Neither needs a key. Cached 3 hours. If either is down, the schedule just shows no weather.

export type DayWx = { hi: number; lo: number; rain: number; sky: string };
export type Forecast = { place: string; days: Record<string, DayWx> };

const SKY: [number, string][] = [
  [0, "Clear"], [1, "Mostly clear"], [2, "Partly cloudy"], [3, "Cloudy"], [45, "Fog"], [48, "Fog"],
  [51, "Drizzle"], [53, "Drizzle"], [55, "Drizzle"], [56, "Freezing drizzle"], [57, "Freezing drizzle"],
  [61, "Rain"], [63, "Rain"], [65, "Heavy rain"], [66, "Freezing rain"], [67, "Freezing rain"],
  [71, "Snow"], [73, "Snow"], [75, "Heavy snow"], [77, "Snow"], [80, "Showers"], [81, "Showers"], [82, "Heavy showers"],
  [85, "Snow showers"], [86, "Snow showers"], [95, "Storms"], [96, "Storms, hail"], [99, "Storms, hail"],
];
const sky = (code: number) => SKY.find(([c]) => c === code)?.[1] ?? "";

const load = unstable_cache(
  async (zip: string): Promise<Forecast | null> => {
    try {
      const g = await fetch(`https://api.zippopotam.us/us/${zip}`, { signal: AbortSignal.timeout(4000) });
      if (!g.ok) return null;
      const z = (await g.json()) as { places?: { "place name": string; "state abbreviation": string; latitude: string; longitude: string }[] };
      const p = z.places?.[0];
      if (!p) return null;
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(p.latitude)}&longitude=${encodeURIComponent(p.longitude)}` +
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&temperature_unit=fahrenheit&timezone=America%2FChicago&forecast_days=16";
      const f = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!f.ok) return null;
      const j = (await f.json()) as { daily?: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[]; weather_code: number[] } };
      const d = j.daily;
      if (!d?.time?.length) return null;
      const days: Record<string, DayWx> = {};
      d.time.forEach((t, i) => {
        days[t] = { hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]), rain: Math.round(d.precipitation_probability_max[i] ?? 0), sky: sky(d.weather_code[i]) };
      });
      return { place: `${p["place name"]}, ${p["state abbreviation"]}`, days };
    } catch {
      return null;
    }
  },
  ["ops-weather"],
  { revalidate: 10800 },
);

/** The forecast near an address (the last 5-digit ZIP in it), or null. */
export async function forecastFor(address: string | null | undefined): Promise<Forecast | null> {
  const zips = (address ?? "").match(/\b\d{5}(?=(-\d{4})?\b)/g);
  const zip = zips?.[zips.length - 1];
  if (!zip) return null;
  return load(zip);
}

