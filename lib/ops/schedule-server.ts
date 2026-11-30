import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCrew, loadRigCrew, loadRigs } from "@/lib/ops/jobs-server";
import { loadRateBook } from "@/lib/ops/capacity-server";
import { rigRateText, rigRates, type RateBook, type RigRates } from "@/lib/ops/capacity";
import { forecastFor, type Forecast } from "@/lib/ops/weather";
import type { Busy, Off } from "@/lib/ops/fit";
import type { CrewPerson, Rig } from "@/lib/ops/schedule";

// What the schedule, booking and Today screens all need: rigs and crews with their real rates, who's off,
// what's already booked, and the forecast at the first shop.

export type ScheduleContext = {
  rigs: Rig[];
  crew: CrewPerson[];
  rigCrew: Record<string, { crew_id: string; lead: boolean }[]>;
  book: RateBook;
  rates: Record<string, RigRates>;
  rateText: Record<string, string>;
  off: (Off & { id: number; note: string | null })[];
  busy: Busy[];
  forecast: Forecast | null;
};

export async function loadScheduleContext(supabase: SupabaseClient, companyId: string, range: { from: string; to: string }): Promise<ScheduleContext> {
  const [rigs, crew, rigCrewMap, book, { data: offRows }, { data: busyRows }, { data: locs }] = await Promise.all([
    loadRigs(supabase, companyId),
    loadCrew(supabase, companyId),
    loadRigCrew(supabase, companyId),
    loadRateBook(supabase, companyId),
    supabase.from("ops_crew_off").select("id, crew_id, from_date, to_date, note").eq("company_id", companyId).gte("to_date", range.from).lte("from_date", range.to).order("from_date"),
    supabase.from("ops_trips").select("id, rig_id, start_date, days").eq("company_id", companyId).in("status", ["scheduled", "in_progress"]).not("start_date", "is", null).lte("start_date", range.to).gte("end_date", range.from).range(0, 1999),
    supabase.from("ops_locations").select("address").eq("company_id", companyId).order("sort").limit(3),
  ]);
  const rigCrew = Object.fromEntries([...rigCrewMap.entries()]);
  const crewById = new Map(crew.map((c) => [c.id, c]));
  const rates: Record<string, RigRates> = {};
  const rateText: Record<string, string> = {};
  for (const r of rigs) {
    const regular = (rigCrew[r.id] ?? []).map((x) => crewById.get(x.crew_id)).filter((c): c is CrewPerson => !!c);
    rates[r.id] = rigRates(r, regular, book);
    rateText[r.id] = rigRateText(r, rates[r.id]);
  }
  const address = ((locs ?? []) as { address: string | null }[]).map((l) => l.address).find((a) => !!a && /\b\d{5}\b/.test(a)) ?? null;
  return {
    rigs,
    crew,
    rigCrew,
    book,
    rates,
    rateText,
    off: ((offRows ?? []) as { id: number; crew_id: string; from_date: string; to_date: string; note: string | null }[]).map((o) => ({ id: o.id, crew_id: o.crew_id, from: o.from_date, to: o.to_date, note: o.note })),
    busy: ((busyRows ?? []) as { id: string; rig_id: string | null; start_date: string; days: number }[]).map((b) => ({ trip_id: b.id, rig_id: b.rig_id, start: b.start_date, days: Number(b.days) || 1 })),
    forecast: await forecastFor(address),
  };
}
