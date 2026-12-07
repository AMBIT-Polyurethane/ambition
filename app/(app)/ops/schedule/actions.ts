"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { RIG_COLORS, RIG_DOES, isDay, todayCentral, tripLabel, type JobLine } from "@/lib/ops/schedule";
import { LINE_COLS, toLine } from "@/lib/ops/jobs-server";
import { bookedText } from "@/lib/ops/trip-text";
import { prettyPhone, sendSms, smsErrorText, smsReady } from "@/lib/sms";
import { recordSmsConsent } from "@/lib/sms-consent";
import { usPhone } from "@/lib/sms-text";

// AMBIT-OPS scheduling: rigs and crews (forms), and the rig board and job page (called from the
// screen). Saved with the person's own login; the database checks the role and the workspace.

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const go = (path: string, kind: "msg" | "err", text: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(text)}`);
const UUID = /^[0-9a-f-]{36}$/i;
const RIGS = "/ops/schedule/rigs";

export type Done = { ok: true; msg?: string } | { ok: false; error: string };
const fail = (e: { message: string } | null | undefined, fallback = "That didn't save. Try again."): Done => ({ ok: false, error: e?.message || fallback });

function perDay(v: string, max: number) {
  const n = Number(v.replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

// ------------------------------------------------------------------ rigs
export async function saveRig(f: FormData) {
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  const id = s(f, "id");
  const does = f.getAll("does").map(String).filter((d) => RIG_DOES.some((x) => x.key === d));
  const oc = perDay(s(f, "oc_sets_day"), 50);
  const cc = perDay(s(f, "cc_sets_day"), 50);
  const sq = perDay(s(f, "sqft_day"), 200000);
  const row = {
    name: s(f, "name").slice(0, 40),
    location_id: UUID.test(s(f, "location_id")) ? s(f, "location_id") : null,
    does: does.length ? does : ["other"],
    color: RIG_COLORS.includes(s(f, "color")) ? s(f, "color") : null,
    oc_sets_day: oc ?? 1,
    cc_sets_day: cc ?? 2,
    sqft_day: sq ?? 4000,
    proportioners: Math.max(0, Math.min(4, Math.round(Number(s(f, "proportioners")) || 1))),
    notes: s(f, "notes").slice(0, 300) || null,
  };
  if (!row.name) go(RIGS, "err", "Name the rig (for example Rig 1 or the truck's name).");
  let rigId = id;
  if (id) {
    const { error } = await supabase.from("ops_rigs").update(row).eq("id", id);
    if (error) go(RIGS, "err", error.message);
  } else {
    const { count } = await supabase.from("ops_rigs").select("id", { count: "exact", head: true }).eq("company_id", ws.company.id);
    const { data, error } = await supabase
      .from("ops_rigs")
      .insert({ ...row, company_id: ws.company.id, sort: count ?? 0, color: row.color ?? RIG_COLORS[(count ?? 0) % RIG_COLORS.length] })
      .select("id")
      .single();
    if (error || !data) go(RIGS, "err", error?.message ?? "That rig didn't save.");
    rigId = data!.id;
  }
  const crew = f.getAll("crew").map(String).filter((c) => UUID.test(c));
  const lead = s(f, "lead");
  if (f.has("crew_set")) {
    const { error } = await supabase.rpc("ops_rig_set_crew", { p_rig: rigId, p_crew: crew, p_lead: UUID.test(lead) && crew.includes(lead) ? lead : crew[0] ?? null });
    if (error) go(RIGS, "err", error.message);
  }
  revalidatePath(RIGS);
  revalidatePath("/ops/schedule");
  go(RIGS, "msg", id ? `${row.name} saved.` : `${row.name} added.`);
}

export async function setRigActive(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const on = s(f, "on") === "1";
  const { error } = await supabase.from("ops_rigs").update({ active: on }).eq("id", s(f, "id"));
  if (error) go(RIGS, "err", error.message);
  revalidatePath(RIGS);
  revalidatePath("/ops/schedule");
  go(RIGS, "msg", on ? "Rig is back on the board." : "Rig taken off the board. Its past trips stay.");
}

// ------------------------------------------------------------------ crew
export async function addCrew(f: FormData) {
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  const name = s(f, "name").slice(0, 60);
  if (name.length < 2) go(RIGS, "err", "Type the person's name.");
  const { error } = await supabase.from("ops_crew").insert({ company_id: ws.company.id, name, phone: s(f, "phone").slice(0, 30) || null });
  if (error) go(RIGS, "err", error.message);
  revalidatePath(RIGS);
  go(RIGS, "msg", `${name} added to your crew list.`);
}

export async function saveCrew(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const name = s(f, "name").slice(0, 60);
  if (name.length < 2) go(RIGS, "err", "Type the person's name.");
  const sprays = s(f, "sprays") === "1";
  const { error } = await supabase
    .from("ops_crew")
    .update({
      name,
      phone: s(f, "phone").slice(0, 30) || null,
      sprays,
      oc_sets_day: sprays ? perDay(s(f, "oc_sets_day"), 50) : null,
      cc_sets_day: sprays ? perDay(s(f, "cc_sets_day"), 50) : null,
    })
    .eq("id", s(f, "id"));
  if (error) go(RIGS, "err", error.message);
  revalidatePath(RIGS);
  go(RIGS, "msg", `${name} saved.`);
}

export async function setCrewActive(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const on = s(f, "on") === "1";
  const { error } = await supabase.from("ops_crew").update({ active: on }).eq("id", s(f, "id"));
  if (error) go(RIGS, "err", error.message);
  revalidatePath(RIGS);
  go(RIGS, "msg", on ? "Back on the crew list." : "Taken off the crew list. Past trips keep their name.");
}

// ------------------------------------------------------------------ time off
export async function addTimeOff(f: FormData) {
  const { supabase, ws, profile } = await requireOps(opsCan.dispatch);
  const crew = s(f, "crew_id");
  const from = s(f, "from");
  const to = s(f, "to") || from;
  if (!UUID.test(crew)) go(RIGS, "err", "Pick who's off.");
  if (!isDay(from) || !isDay(to) || to < from) go(RIGS, "err", "Pick the first and last day off.");
  const { error } = await supabase.from("ops_crew_off").insert({
    company_id: ws.company.id, crew_id: crew, from_date: from, to_date: to, note: s(f, "note").slice(0, 200) || null, by_name: profile.full_name ?? profile.email,
  });
  if (error) go(RIGS, "err", /ops_crew_off/.test(error.message) ? "Time off needs the 0123 database update first (Supabase > SQL Editor)." : error.message);
  revalidatePath(RIGS);
  revalidatePath("/ops/schedule");
  go(RIGS, "msg", "Time off saved. The schedule flags any trip they're on.");
}

export async function removeTimeOff(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const { error } = await supabase.from("ops_crew_off").delete().eq("id", Number(s(f, "id")));
  if (error) go(RIGS, "err", error.message);
  revalidatePath(RIGS);
  revalidatePath("/ops/schedule");
  go(RIGS, "msg", "Time off removed.");
}

// ------------------------------------------------------------------ the rig board
export async function scheduleTrip(input: { trip: string; rig: string | null; start: string; days: number; time?: string | null; crew?: string[] | null }): Promise<Done> {
  const { supabase } = await requireOps(opsCan.dispatch);
  if (!UUID.test(input.trip)) return { ok: false, error: "Trip not found." };
  if (!isDay(input.start)) return { ok: false, error: "Pick a day." };
  const time = input.time && /^\d{1,2}:\d{2}$/.test(input.time) ? input.time : null;
  const { error } = await supabase.rpc("ops_trip_schedule", {
    p_trip: input.trip,
    p_rig: input.rig && UUID.test(input.rig) ? input.rig : null,
    p_start: input.start,
    p_days: Math.max(1, Math.min(60, Math.round(Number(input.days) || 1))),
    p_time: time,
    p_crew: input.crew ? input.crew.filter((c) => UUID.test(c)) : null,
  });
  if (error) return fail(error);
  revalidatePath("/ops/schedule");
  return { ok: true };
}

/**
 * Book a trip from the booking screen: rig, dates, arrival window and crew, then (if asked) text the customer the
 * dates and ask them to reply YES (api/twilio/inbound marks it confirmed). The text is written here from the trip,
 * not taken from the screen.
 */
export async function bookTrip(input: {
  trip: string; rig: string | null; start: string; days: number; time: string | null; minutes: number; crew: string[];
  text: boolean; phone: string; consent: boolean; remind: boolean; message?: string;
}): Promise<Done> {
  const { supabase, ws, profile } = await requireOps(opsCan.dispatch);
  if (!UUID.test(input.trip)) return { ok: false, error: "Trip not found." };
  if (!isDay(input.start)) return { ok: false, error: "Pick the first day." };
  if (input.start < todayCentral()) return { ok: false, error: "That day has already gone by." };
  const days = Math.max(1, Math.min(60, Math.round(Number(input.days) || 1)));
  const time = input.time && /^\d{1,2}:\d{2}$/.test(input.time) ? input.time : null;
  const minutes = [0, 30, 60, 120].includes(Number(input.minutes)) ? Number(input.minutes) : 30;
  const phone = input.text ? usPhone(input.phone) : null;
  if (input.text && !phone) return { ok: false, error: "That isn't a 10-digit US cell number." };
  if (input.text && !input.consent) return { ok: false, error: "Only text customers who said it's OK." };

  const { error } = await supabase.rpc("ops_trip_schedule", {
    p_trip: input.trip,
    p_rig: input.rig && UUID.test(input.rig) ? input.rig : null,
    p_start: input.start,
    p_days: days,
    p_time: time,
    p_crew: (input.crew ?? []).filter((c) => UUID.test(c)),
  });
  if (error) return fail(error);
  await supabase.from("ops_trips").update({ arrive_minutes: minutes }).eq("id", input.trip);

  let note = "";
  if (input.text && phone) {
    if (!smsReady()) note = " Texting isn't turned on yet, so call the customer.";
    else {
      const { data: t } = await supabase
        .from("ops_trips")
        .select("id, start_date, days, start_time, arrive_minutes, job:ops_jobs!inner(title, customer:ops_customers(name, first_name))")
        .eq("id", input.trip)
        .maybeSingle();
      const job = (t as unknown as { job: { title: string | null; customer: { name: string; first_name: string | null } | null } | null } | null)?.job;
      await recordSmsConsent({
        phone, optedIn: true, source: "ops_customer", name: job?.customer?.name ?? null, company: ws.company.name, ref: input.trip,
        text: `The customer told ${ws.brand || ws.company.name} it's OK to text them about their appointment (recorded by ${profile.full_name ?? profile.email}).`,
      });
      const body = bookedText({
        company: ws.brand || ws.company.name, customer: job?.customer?.first_name || job?.customer?.name || null, what: job?.title ?? null,
        start: input.start, days, time, minutes, phone: prettyPhone(ws.company.phone) ?? ws.company.phone ?? null,
      });
      const r = await sendSms({ to: phone, body, kind: "ops_trip", ref: input.trip });
      if (r.status === "sent") {
        const { error: ce } = await supabase.rpc("ops_trip_confirm", { p_trip: input.trip, p_state: "asked", p_phone: phone });
        if (ce) note = ` The text went, but the app couldn't mark it as waiting on them (${ce.message}).`;
        else {
          if (!input.remind) await supabase.from("ops_trips").update({ remind_sent_at: new Date().toISOString() }).eq("id", input.trip);
          note = " Texted the customer; it shows as confirmed when they reply YES.";
        }
      } else note = ` The text didn't go: ${smsErrorText(r.error) ?? r.error ?? "unknown problem"}. Call the customer.`;
    }
  }
  revalidatePath("/ops/schedule");
  go(`/ops/schedule?d=${input.start}`, note.includes("didn't") || note.includes("couldn't") ? "err" : "msg", `Booked.${note}`);
  return { ok: true };
}

/** The customer confirmed (or turned down) the dates on the phone, or clear it. */
export async function markConfirmed(trip: string, state: "yes" | "no" | "none"): Promise<Done> {
  const { supabase } = await requireOps(opsCan.dispatch);
  if (!UUID.test(trip) || !["yes", "no", "none"].includes(state)) return { ok: false, error: "Trip not found." };
  const { error } = await supabase.rpc("ops_trip_confirm", { p_trip: trip, p_state: state, p_phone: null });
  if (error) return fail(error, /ops_trip_confirm/.test(error.message) ? "This needs the 0123 database update first." : undefined);
  revalidatePath("/ops/schedule");
  const { data } = await supabase.from("ops_trips").select("start_date").eq("id", trip).maybeSingle();
  go(`/ops/schedule${data?.start_date ? `?d=${data.start_date}` : ""}`, "msg", state === "yes" ? "Marked as confirmed." : state === "no" ? "Marked: the customer can't do those dates." : "Confirmation cleared.");
  return { ok: true };
}

export async function unscheduleTrip(trip: string): Promise<Done> {
  const { supabase } = await requireOps(opsCan.dispatch);
  const { error } = await supabase.rpc("ops_trip_unschedule", { p_trip: trip });
  if (error) return fail(error);
  revalidatePath("/ops/schedule");
  return { ok: true };
}

export async function setTripCrew(trip: string, crew: string[], lead: string | null): Promise<Done> {
  const { supabase } = await requireOps(opsCan.dispatch);
  const ids = crew.filter((c) => UUID.test(c));
  const { error } = await supabase.rpc("ops_trip_set_crew", { p_trip: trip, p_crew: ids, p_lead: lead && ids.includes(lead) ? lead : ids[0] ?? null });
  if (error) return fail(error);
  revalidatePath("/ops/schedule");
  return { ok: true };
}

export async function saveTrip(trip: string, patch: { name?: string; notes?: string }): Promise<Done> {
  const { supabase } = await requireOps(opsCan.dispatch);
  const row: Record<string, unknown> = {};
  if (patch.name !== undefined) {
    const n = patch.name.trim().slice(0, 80);
    if (!n) return { ok: false, error: "Name the trip." };
    row.name = n;
    row.name_auto = false;
  }
  if (patch.notes !== undefined) row.notes = patch.notes.trim().slice(0, 1000) || null;
  const { error } = await supabase.from("ops_trips").update(row).eq("id", trip);
  if (error) return fail(error);
  revalidatePath("/ops/schedule");
  return { ok: true };
}

/** All of a job's work and which trip each piece is on (the trip screen ticks what goes on a trip). */
export async function jobWork(job: string): Promise<{ ok: true; lines: (JobLine & { trip: { id: string; seq: number; name: string; status: string; start_date: string | null; days: number } | null })[] } | { ok: false; error: string }> {
  const { supabase } = await requireOps(opsCan.jobs);
  if (!UUID.test(job)) return { ok: false, error: "Job not found." };
  const { data, error } = await supabase.from("ops_job_lines").select(`${LINE_COLS}, trip:ops_trips(id, seq, name, status, start_date, days)`).eq("job_id", job).order("sort");
  if (error) return fail(error) as { ok: false; error: string };
  return {
    ok: true,
    lines: ((data ?? []) as Record<string, unknown>[]).map((r) => ({ ...toLine(r), trip: (r.trip as { id: string; seq: number; name: string; status: string; start_date: string | null; days: number } | null) ?? null })),
  };
}

/**
 * One step from the trip screen: the work ticked for this trip (work unticked goes back to "Not scheduled"), its name
 * (empty = named from its work), then the rig, days and crew on the board.
 */
export async function planTrip(input: { trip: string; lines: string[]; name: string; rig: string | null; start: string; days: number; time?: string | null; crew?: string[] | null; notes?: string }): Promise<Done> {
  const { supabase } = await requireOps(opsCan.dispatch);
  if (!UUID.test(input.trip)) return { ok: false, error: "Trip not found." };
  if (!isDay(input.start)) return { ok: false, error: "Pick the first day." };
  const { data: tr } = await supabase.from("ops_trips").select("id, job_id, status").eq("id", input.trip).maybeSingle<{ id: string; job_id: string; status: string }>();
  if (!tr) return { ok: false, error: "Trip not found." };
  if (tr.status !== "unscheduled" && tr.status !== "scheduled") return { ok: false, error: "This trip is already started or done." };
  const { data: all } = await supabase.from("ops_job_lines").select("id, trip_id, kind").eq("job_id", tr.job_id);
  const rows = (all ?? []) as { id: string; trip_id: string | null; kind: string }[];
  const want = new Set(input.lines.filter((id) => rows.some((r) => r.id === id)));
  if (!want.size) return { ok: false, error: "Tick at least one item for this trip." };
  const add = rows.filter((r) => want.has(r.id) && r.trip_id !== tr.id).map((r) => r.id);
  const out = rows.filter((r) => r.trip_id === tr.id && !want.has(r.id)).map((r) => r.id);
  // Add first (so the trip is never empty), then the unticked work goes to the job's other unscheduled trip, else a new one.
  if (add.length) {
    const { error } = await supabase.rpc("ops_lines_to_trip", { p_lines: add, p_trip: tr.id, p_name: null });
    if (error) return fail(error);
  }
  if (out.length) {
    const { data: other } = await supabase.from("ops_trips").select("id").eq("job_id", tr.job_id).eq("status", "unscheduled").neq("id", tr.id).order("seq").limit(1);
    const { error } = await supabase.rpc("ops_lines_to_trip", { p_lines: out, p_trip: (other?.[0] as { id: string } | undefined)?.id ?? null, p_name: null });
    if (error) return fail(error);
  }
  const typed = input.name.trim().slice(0, 80);
  const kinds = rows.filter((r) => want.has(r.id)).map((r) => r.kind);
  const { error: ne } = await supabase.from("ops_trips").update({ name: typed || tripLabel(kinds), name_auto: !typed, ...(input.notes !== undefined ? { notes: input.notes.trim().slice(0, 1000) || null } : {}) }).eq("id", tr.id);
  if (ne) return fail(ne);
  const time = input.time && /^\d{1,2}:\d{2}$/.test(input.time) ? input.time : null;
  const { error } = await supabase.rpc("ops_trip_schedule", {
    p_trip: tr.id,
    p_rig: input.rig && UUID.test(input.rig) ? input.rig : null,
    p_start: input.start,
    p_days: Math.max(1, Math.min(60, Math.round(Number(input.days) || 1))),
    p_time: time,
    p_crew: input.crew ? input.crew.filter((c) => UUID.test(c)) : null,
  });
  if (error) return fail(error);
  revalidatePath("/ops/schedule");
  revalidatePath(`/ops/jobs/${tr.job_id}`);
  return { ok: true, msg: out.length ? "Scheduled. The rest of the job is waiting under Not scheduled." : "Scheduled." };
}

/** Moves the picked work into another trip (null = a new trip). */
export async function moveLines(lines: string[], trip: string | null, name?: string): Promise<Done> {
  const { supabase } = await requireOps(opsCan.dispatch);
  const ids = lines.filter((l) => UUID.test(l));
  if (!ids.length) return { ok: false, error: "Tick the work to move first." };
  const { error } = await supabase.rpc("ops_lines_to_trip", { p_lines: ids, p_trip: trip && UUID.test(trip) ? trip : null, p_name: name?.trim() || null });
  if (error) return fail(error);
  revalidatePath("/ops/schedule");
  return { ok: true, msg: trip ? "Moved." : "New trip made. Put it on the board when you're ready." };
}

// ------------------------------------------------------------------ jobs
export async function saveJobNotes(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const id = s(f, "id");
  const back = `/ops/jobs/${id}`;
  const { error } = await supabase.from("ops_jobs").update({ crew_notes: s(f, "crew_notes").slice(0, 2000) || null }).eq("id", id);
  if (error) go(back, "err", error.message);
  revalidatePath(back);
  go(back, "msg", "Saved. The crew sees these notes on every trip.");
}

export async function cancelJob(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const id = s(f, "id");
  const back = `/ops/jobs/${id}`;
  const { error } = await supabase.from("ops_jobs").update({ status: "cancelled" }).eq("id", id);
  if (error) go(back, "err", error.message);
  await supabase.from("ops_trips").update({ status: "cancelled" }).eq("job_id", id).in("status", ["unscheduled", "scheduled"]);
  revalidatePath("/ops/schedule");
  revalidatePath(back);
  go(back, "msg", "Job cancelled. Its trips are off the board.");
}

export async function reopenJob(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const id = s(f, "id");
  const back = `/ops/jobs/${id}`;
  const { error } = await supabase.from("ops_jobs").update({ status: "open" }).eq("id", id);
  if (error) go(back, "err", error.message);
  await supabase.from("ops_trips").update({ status: "unscheduled", start_date: null, rig_id: null }).eq("job_id", id).eq("status", "cancelled");
  revalidatePath("/ops/schedule");
  go(back, "msg", "Job open again. Its trips are back in the not-scheduled list.");
}

/** A quote signed before jobs existed. */
export async function makeJob(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const quote = s(f, "quote");
  const { data, error } = await supabase.rpc("ops_quote_make_job", { p_quote: quote });
  if (error || !data) go(`/ops/quotes/${quote}`, "err", error?.message ?? "That didn't work.");
  revalidatePath("/ops/schedule");
  redirect(`/ops/jobs/${data}?msg=${encodeURIComponent("Job made. Put its trip on the board.")}`);
}

/** The customer said yes without signing online (signed paper, in person, by phone). */
export async function markSold(input: { quote: string; option: string; addons: string[]; note: string }): Promise<Done & { job?: string }> {
  const { supabase } = await requireOps(opsCan.quote);
  if (!UUID.test(input.quote) || !UUID.test(input.option)) return { ok: false, error: "Pick the option they chose." };
  const { data, error } = await supabase.rpc("ops_quote_mark_sold", {
    p_quote: input.quote,
    p_option: input.option,
    p_addons: input.addons.filter((a) => UUID.test(a)),
    p_note: input.note.trim().slice(0, 300),
  });
  if (error) return fail(error);
  revalidatePath(`/ops/quotes/${input.quote}`);
  revalidatePath("/ops/schedule");
  return { ok: true, job: (data as string | null) ?? undefined };
}
