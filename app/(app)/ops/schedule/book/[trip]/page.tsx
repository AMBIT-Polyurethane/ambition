import { notFound } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { LINE_COLS, TRIP_COLS, toLine } from "@/lib/ops/jobs-server";
import { loadScheduleContext } from "@/lib/ops/schedule-server";
import { checkStock } from "@/lib/ops/stock-check-server";
import { bestFits } from "@/lib/ops/fit";
import { estimate, rigRateText } from "@/lib/ops/capacity";
import { addDays, isDay, todayCentral, weekStart, workText, type Trip } from "@/lib/ops/schedule";
import { smsReady, prettyPhone } from "@/lib/sms";
import { usPhone } from "@/lib/sms-text";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { TopBar } from "@/components/ui";
import { BookForm, type RigOption } from "./book-form";

export const metadata = { title: "Book a trip" };
export const dynamic = "force-dynamic";

type TripRow = Trip & {
  job: {
    id: string; number: number; title: string | null; status: string;
    customer: { id: string; name: string; first_name: string | null; phone: string | null } | null;
    property: { street: string | null; city: string | null; state: string | null } | null;
  } | null;
  confirm_phone?: string | null;
};

/** Book a trip: pick a rig (with the days it takes there and its first free run), the dates and crew, check the
 *  material, and text the customer to confirm. */
export default async function BookTripPage({ params, searchParams }: { params: Promise<{ trip: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { trip: id } = await params;
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const co = ws.company.id;
  const today = todayCentral();
  const { data: tripData } = await supabase
    .from("ops_trips")
    .select(`${TRIP_COLS}, confirm_phone, job:ops_jobs!inner(id, number, title, status, customer:ops_customers(id, name, first_name, phone), property:ops_properties(street, city, state))`)
    .eq("id", id)
    .maybeSingle();
  const t = tripData as unknown as TripRow | null;
  if (!t || !t.job || t.status === "done" || t.status === "cancelled") notFound();

  const [ctx, { data: lineRows }, { data: crewRows }] = await Promise.all([
    loadScheduleContext(supabase, co, { from: today, to: addDays(today, 70) }),
    supabase.from("ops_job_lines").select(LINE_COLS).eq("trip_id", id).order("sort"),
    supabase.from("ops_trip_crew").select("crew_id, lead").eq("trip_id", id),
  ]);
  const lines = (lineRows ?? []).map((r) => toLine(r as Record<string, unknown>));

  // Every rig that does the work: its days (regular crew's rates) and its first free run of weekdays.
  const fits = bestFits({
    lines, rigs: ctx.rigs, crew: ctx.crew, rigCrew: ctx.rigCrew, book: ctx.book, busy: ctx.busy, off: ctx.off,
    from: addDays(today, 1), notBefore: t.not_before ?? null, skipTrip: t.id, horizon: 70, limit: 20,
  });
  const options: RigOption[] = fits.map((f) => {
    const rig = ctx.rigs.find((r) => r.id === f.rig_id)!;
    const est = estimate(lines, f.rates);
    return {
      id: rig.id, name: rig.name, color: rig.color, proportioners: rig.proportioners, rateText: rigRateText(rig, f.rates),
      exact: est.exact, days: est.days, parts: est.parts, start: f.start, best: !!f.best,
      crew: (ctx.rigCrew[rig.id] ?? []).map((c) => c.crew_id),
    };
  });
  // The rig and start to show first: the link's, the trip's own, else the best fit.
  const pickRig = (sp.rig && options.find((o) => o.id === sp.rig)) || (t.rig_id && options.find((o) => o.id === t.rig_id)) || options[0] || null;
  const start = isDay(sp.start) ? sp.start : t.start_date ?? pickRig?.start ?? addDays(today, 1);

  // Material: this trip plus everything else booked that week.
  const wk = weekStart(start);
  const { data: weekTrips } = await supabase.from("ops_trips").select("id, rig_id").eq("company_id", co).in("status", ["scheduled", "in_progress"]).lte("start_date", addDays(wk, 6)).gte("end_date", wk).neq("id", id);
  const stock = await checkStock(supabase, co, (weekTrips ?? []) as { id: string; rig_id: string | null }[], { extraLines: lines });

  const customer = t.job.customer;
  const phone = usPhone(t.confirm_phone ?? customer?.phone ?? "");
  // Did this number reply STOP, or agree to texts already? (Those tables are AMBIT's, so read them as the server.)
  const db = serviceReady() ? serviceClient() : null;
  const [{ data: optout }, { data: consent }] = phone && db
    ? await Promise.all([
        db.from("sms_optout").select("phone").eq("phone", `+1${phone}`).maybeSingle(),
        db.from("sms_consents").select("opted_in").eq("phone", phone).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      ])
    : [{ data: null }, { data: null }];
  const place = [t.job.property?.street, t.job.property?.city].filter(Boolean).join(", ");
  const companyPhone = prettyPhone(ws.company.phone) ?? ws.company.phone ?? null;

  return (
    <main className="shell ops-wide">
      <TopBar title={t.status === "unscheduled" ? "Book a trip" : "Change the booking"} back={`/ops/schedule${t.start_date ? `?d=${t.start_date}` : ""}`} />
      <div className="col tight">
        <b style={{ fontSize: 20 }}>#{t.job.number} {customer?.name ?? "Customer"}</b>
        <span className="small muted">{t.name}{place ? ` · ${place}` : ""} · {workText(lines)}</span>
      </div>
      <BookForm
        trip={{ id: t.id, status: t.status, start_date: t.start_date, days: t.days, start_time: t.start_time, arrive_minutes: t.arrive_minutes ?? 30, confirm_state: t.confirm_state ?? "none", rig_id: t.rig_id }}
        tripCrew={((crewRows ?? []) as { crew_id: string; lead: boolean }[]).sort((a, b) => Number(b.lead) - Number(a.lead)).map((c) => c.crew_id)}
        options={options}
        rigsAll={ctx.rigs.map((r) => ({ id: r.id, name: r.name }))}
        firstRig={pickRig?.id ?? null}
        firstStart={start}
        crew={ctx.crew.map((c) => ({ id: c.id, name: c.name }))}
        off={ctx.off.map((o) => ({ crew_id: o.crew_id, from: o.from, to: o.to }))}
        stock={{ week: wk, rows: stock.rows.map((r) => ({ name: r.name, unit: r.unit, need: r.need, have: r.onRig + r.inShop, coming: r.coming, short: r.short, product_id: r.product_id })) }}
        sms={{ ready: smsReady(), phone: phone ? prettyPhone(phone) ?? phone : "", optedOut: !!optout, consented: consent?.opted_in === true }}
        text={{ company: ws.brand || ws.company.name, customer: customer?.first_name || customer?.name || null, what: t.job.title, phone: companyPhone }}
        notBefore={t.not_before ?? null}
        today={today}
      />
    </main>
  );
}
