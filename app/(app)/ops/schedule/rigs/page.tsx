import Link from "next/link";
import { CalendarOff, CircleAlert, CircleCheck, KeyRound, Plus, Trash2, Truck, UserRound } from "lucide-react";
import { requireOps, locationsOf } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { loadCrew, loadRigCrew, loadRigs } from "@/lib/ops/jobs-server";
import { RIG_COLORS, RIG_DEFAULTS, RIG_DOES, rangeText, todayCentral, daySpan, type CrewPerson, type Rig } from "@/lib/ops/schedule";
import { Submit } from "@/components/forms";
import { TopBar } from "@/components/ui";
import { RigEquipment } from "@/components/ops/equipment/rig-equipment";
import { loadRigEquipment } from "@/lib/ops/equipment-server";
import { addCrew, addTimeOff, removeTimeOff, saveCrew, saveRig, setCrewActive, setRigActive } from "../actions";

export const metadata = { title: "Rigs and crews" };
export const dynamic = "force-dynamic";

export default async function RigsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  // Team members with a crew login show up on the crew list by themselves.
  await supabase.rpc("ops_crew_sync");
  const today = todayCentral();
  const [rigs, crew, rigCrew, locations, { data: offRows }, eq] = await Promise.all([
    loadRigs(supabase, ws.company.id, true),
    loadCrew(supabase, ws.company.id, true),
    loadRigCrew(supabase, ws.company.id),
    locationsOf(supabase, ws.company.id),
    supabase.from("ops_crew_off").select("id, crew_id, from_date, to_date, note").eq("company_id", ws.company.id).gte("to_date", today).order("from_date").limit(200),
    loadRigEquipment(supabase, ws.company.id),
  ]);
  const active = crew.filter((c) => c.active);
  const offs = (offRows ?? []) as { id: number; crew_id: string; from_date: string; to_date: string; note: string | null }[];
  const nameOf = new Map(crew.map((c) => [c.id, c.name]));
  return (
    <main className="shell">
      <TopBar
        title="Rigs and crews"
        back="/ops/schedule"
        right={
          <span className="row" style={{ gap: 6 }}>
            <Link href="/ops/equipment" className="btn sm dark">Equipment</Link>
            <Link href="/ops/setup/rigs" className="btn sm dark">Rig setup</Link>
            <Link href="/ops/setup/installers" className="btn sm dark">Installers and pay</Link>
          </span>
        }
      />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}
      <p className="small muted" style={{ margin: 0 }}>
        Each rig is a row on the schedule. The schedule works out how many days a job takes from the sprayers&apos; rates: their real ones from the last 8 weeks of work orders once there are 3 days of them, else the starting rates you type below, else the rig&apos;s &quot;day&apos;s work&quot;. A rig with 2 proportioners runs 2 guns at once, so its 2 best sprayers&apos; rates add; with 1, only one gun sprays. The regular crew goes on every trip the rig gets (you can change it per trip).
      </p>

      {rigs.map((r) => (
        <RigForm key={r.id} rig={r} crew={active} regular={rigCrew.get(r.id) ?? []} locations={locations} />
      ))}
      <RigForm rig={null} crew={active} regular={[]} locations={locations} nextColor={RIG_COLORS[rigs.length % RIG_COLORS.length]} />

      {eq ? <RigEquipment rigs={rigs.filter((r) => r.active).map((r) => ({ id: r.id, name: r.name }))} equipment={eq.equipment} custom={eq.custom} /> : null}

      <section className="col" style={{ gap: 10, marginTop: 8 }}>
        <div className="row between">
          <b style={{ fontSize: 17 }}>Crew</b>
          <span className="tiny faint">{active.length} on the list</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          People with a crew login (Settings › Team: crew lead, crew member or sub) are added here by themselves. Add helpers by name; they can get a login later.
        </p>
        {crew.length ? (
          <div className="list">
            {crew.map((c) => <CrewRow key={c.id} c={c} />)}
          </div>
        ) : null}
        <form action={addCrew} className="card col" style={{ gap: 10 }}>
          <b><Plus size={16} style={{ verticalAlign: -3 }} /> Add someone by name</b>
          <div className="grid2">
            <input className="input sm" name="name" required maxLength={60} placeholder="Name" aria-label="Name" />
            <input className="input sm" name="phone" maxLength={30} placeholder="Cell (optional)" aria-label="Cell" inputMode="tel" />
          </div>
          <Submit className="btn sm" pendingText="Adding…">Add to crew list</Submit>
        </form>
      </section>

      <section className="col" style={{ gap: 10, marginTop: 8 }}>
        <div className="row between">
          <b style={{ fontSize: 17 }}><CalendarOff size={17} style={{ verticalAlign: -3 }} /> Time off</b>
          <span className="tiny faint">{offs.length} coming up</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>The schedule flags any trip someone is on while they&apos;re off, and best-fit suggestions skip those days for their rig.</p>
        {offs.length ? (
          <div className="list">
            {offs.map((o) => (
              <form key={o.id} action={removeTimeOff} className="item">
                <input type="hidden" name="id" value={o.id} />
                <span className="ic"><CalendarOff size={16} /></span>
                <span className="grow col tight" style={{ minWidth: 0 }}>
                  <b className="small">{nameOf.get(o.crew_id) ?? "Someone"}</b>
                  <span className="tiny faint">{rangeText(o.from_date, daySpan(o.from_date, o.to_date) + 1)}{o.note ? ` · ${o.note}` : ""}</span>
                </span>
                <button type="submit" className="iconbtn" aria-label={`Remove ${nameOf.get(o.crew_id) ?? ""}'s time off`}><Trash2 size={16} /></button>
              </form>
            ))}
          </div>
        ) : null}
        {active.length ? (
          <form action={addTimeOff} className="card col" style={{ gap: 10 }}>
            <b><Plus size={16} style={{ verticalAlign: -3 }} /> Add time off</b>
            <div className="grid3">
              <label className="field"><span className="tiny faint">Who</span>
                <select className="select sm" name="crew_id" required defaultValue="">
                  <option value="" disabled>Pick someone</option>
                  {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="field"><span className="tiny faint">First day off</span><input className="input sm" type="date" name="from" required min={today} /></label>
              <label className="field"><span className="tiny faint">Last day off</span><input className="input sm" type="date" name="to" min={today} /></label>
            </div>
            <input className="input sm" name="note" maxLength={200} placeholder="Note (optional): vacation, doctor, sick" aria-label="Note" />
            <Submit className="btn sm" pendingText="Saving…">Save time off</Submit>
          </form>
        ) : null}
      </section>
    </main>
  );
}

function RigForm({ rig, crew, regular, locations, nextColor }: { rig: Rig | null; crew: CrewPerson[]; regular: { crew_id: string; lead: boolean }[]; locations: { id: string; name: string }[]; nextColor?: string }) {
  const r = rig;
  const color = r?.color ?? nextColor ?? RIG_COLORS[0];
  const lead = regular.find((x) => x.lead)?.crew_id ?? regular[0]?.crew_id ?? "";
  const on = new Set(regular.map((x) => x.crew_id));
  return (
    <form action={saveRig} className={`card col rig-form${r && !r.active ? " off" : ""}`} style={{ gap: 12 }}>
      {r ? <input type="hidden" name="id" value={r.id} /> : null}
      <input type="hidden" name="crew_set" value="1" />
      <div className="row" style={{ gap: 10, alignItems: "center" }}>
        <span className="rig-dot" style={{ background: color }} aria-hidden="true"><Truck size={15} /></span>
        <b className="grow">{r ? r.name : "Add a rig"}</b>
        {r && !r.active ? <span className="pill grey">Off the board</span> : null}
      </div>
      <div className="grid2">
        <label className="field">
          <span className="label">Name</span>
          <input className="input sm" name="name" defaultValue={r?.name ?? ""} required maxLength={40} placeholder="Rig 1" />
        </label>
        <label className="field">
          <span className="label">Home shop</span>
          <select className="select sm" name="location_id" defaultValue={r?.location_id ?? locations[0]?.id ?? ""}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">What it does</legend>
        <div className="chips wrap ops-kinds">
          {RIG_DOES.map((d) => (
            <label key={d.key} className="chip">
              <input type="checkbox" name="does" value={d.key} defaultChecked={r ? r.does.includes(d.key) : d.key === "foam_oc" || d.key === "foam_cc"} /> {d.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">A day&apos;s work</legend>
        <div className="grid3">
          <label className="field"><span className="tiny faint">Open cell sets</span><input className="input sm" name="oc_sets_day" inputMode="decimal" defaultValue={r?.oc_sets_day ?? RIG_DEFAULTS.oc_sets_day} aria-label="Open cell sets a day" /></label>
          <label className="field"><span className="tiny faint">Closed cell sets</span><input className="input sm" name="cc_sets_day" inputMode="decimal" defaultValue={r?.cc_sets_day ?? RIG_DEFAULTS.cc_sets_day} aria-label="Closed cell sets a day" /></label>
          <label className="field"><span className="tiny faint">Sq ft of blown or batts</span><input className="input sm" name="sqft_day" inputMode="numeric" defaultValue={r?.sqft_day ?? RIG_DEFAULTS.sqft_day} aria-label="Square feet of blown or batts a day" /></label>
        </div>
      </fieldset>
      <label className="field">
        <span className="label">Proportioners on the rig</span>
        <select className="select sm" name="proportioners" defaultValue={String(r?.proportioners ?? 1)}>
          <option value="0">None (blow-in or batts only)</option>
          <option value="1">1: One gun sprays at a time</option>
          <option value="2">2: Two guns spray at once, so sprayers&apos; rates add</option>
          <option value="3">3</option>
          <option value="4">4</option>
        </select>
      </label>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Color on the schedule</legend>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {RIG_COLORS.map((c) => (
            <label key={c} className="rig-swatch" style={{ background: c }} title={c}>
              <input type="radio" name="color" value={c} defaultChecked={c === color} aria-label={`Color ${c}`} />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Regular crew</legend>
        {crew.length ? (
          <div className="crew-pick">
            {crew.map((c) => (
              <div key={c.id} className="crew-opt">
                <label className="check grow"><input type="checkbox" name="crew" value={c.id} defaultChecked={on.has(c.id)} /> {c.name}</label>
                <label className="tiny faint check"><input type="radio" name="lead" value={c.id} defaultChecked={c.id === lead} /> Lead</label>
              </div>
            ))}
          </div>
        ) : (
          <span className="small muted">Add people to the crew list below first.</span>
        )}
      </fieldset>
      <label className="field">
        <span className="label">Notes (optional)</span>
        <input className="input sm" name="notes" defaultValue={r?.notes ?? ""} maxLength={300} placeholder="Graco E-30, 300 ft hose" />
      </label>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Submit className="btn sm" pendingText="Saving…">{r ? "Save rig" : "Add rig"}</Submit>
        {r ? (
          <>
            <input type="hidden" name="on" value={r.active ? "0" : "1"} />
            <button formAction={setRigActive} className="btn sm ghost" type="submit">{r.active ? "Take off the board" : "Put back on the board"}</button>
          </>
        ) : null}
      </div>
    </form>
  );
}

function CrewRow({ c }: { c: CrewPerson }) {
  return (
    <form action={saveCrew} className={`item crew-row${c.active ? "" : " off"}`}>
      <input type="hidden" name="id" value={c.id} />
      <span className="ic">{c.profile_id ? <KeyRound size={16} /> : <UserRound size={16} />}</span>
      <div className="grow col tight" style={{ minWidth: 0, gap: 4 }}>
        <div className="row" style={{ gap: 6 }}>
          <input className="input sm" name="name" defaultValue={c.name} maxLength={60} aria-label="Name" style={{ flex: 2 }} />
          <input className="input sm" name="phone" defaultValue={c.phone ?? ""} maxLength={30} placeholder="Cell" aria-label="Cell" style={{ flex: 1.3 }} />
        </div>
        <div className="row crew-rates" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <label className="check tiny"><input type="checkbox" name="sprays" value="1" defaultChecked={c.sprays} /> Sprays foam</label>
          <label className="tiny faint row" style={{ gap: 4, alignItems: "center" }}>Open cell <input className="input sm" name="oc_sets_day" inputMode="decimal" defaultValue={c.oc_sets_day ?? ""} placeholder="sets/day" aria-label={`${c.name}: open cell sets a day`} style={{ width: 78 }} /></label>
          <label className="tiny faint row" style={{ gap: 4, alignItems: "center" }}>Closed cell <input className="input sm" name="cc_sets_day" inputMode="decimal" defaultValue={c.cc_sets_day ?? ""} placeholder="sets/day" aria-label={`${c.name}: closed cell sets a day`} style={{ width: 78 }} /></label>
        </div>
        <span className="tiny faint">{c.profile_id ? "Has a login" : "Name only"}{c.active ? "" : " · off the list"}{c.sprays ? " · starting rates; the real ones take over after 3 days of work orders" : ""}</span>
      </div>
      <div className="row" style={{ gap: 4 }}>
        <Submit className="btn sm dark" pendingText="…">Save</Submit>
        <input type="hidden" name="on" value={c.active ? "0" : "1"} />
        <button formAction={setCrewActive} type="submit" className="btn sm ghost">{c.active ? "Remove" : "Add back"}</button>
      </div>
    </form>
  );
}
