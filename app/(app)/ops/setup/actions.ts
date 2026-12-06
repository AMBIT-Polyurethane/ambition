"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan, opsRoleLabel } from "@/lib/ops/roles";
import { RIG_COLORS } from "@/lib/ops/schedule";
import { RIG_BODIES, RIG_TYPES, cleanMachines, type Machine } from "@/lib/ops/machines";
import { syncRigMachines } from "@/lib/ops/equipment-server";
import { cleanPay, type CrewPay } from "@/lib/ops/pay";
import { currentOrigin } from "@/lib/origin";
import { newToken } from "@/lib/invites";
import { sendOpsInvite } from "@/lib/ops/invite";
import { sendBetaInvite } from "@/lib/ops/beta";

// AMBIT-OPS first-time setup (0134): rigs and their machines, installers with their output and pay, and the
// bidding yields. Used by the beta first steps and any time later from Rigs and crews.

type Res = { ok: true; id: string; note?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: unknown, lo: number, hi: number) => {
  const x = Number(String(v ?? "").replace(/[$,\s]/g, ""));
  return String(v ?? "").trim() !== "" && Number.isFinite(x) && x >= lo && x <= hi ? Math.round(x * 100) / 100 : null;
};
const t = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const needs134 = (m: string) => (/truck_number|rig_type|machines|bags_day|ops_crew_pay|title|column/i.test(m) ? "This needs database update 0134 first." : m);

export type RigInput = {
  id?: string | null;
  truck_number: string;
  rig_type: string;
  body: string | null;
  body_note: string;
  machines: Machine[];
  sets_day: string;
  cc_sets_day: string;
  bags_day: string;
  sqft_day: string;
  notes: string;
};

export async function saveRigSetup(input: RigInput): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  const truck = t(input.truck_number, 20);
  if (!truck) return { ok: false, error: "Give the truck a number (the last 4 of the VIN, or 1, 2, 3…)." };
  const type = RIG_TYPES.some((x) => x.key === input.rig_type) ? input.rig_type : "foam";
  const body = RIG_BODIES.some((x) => x.key === input.body) ? input.body : null;
  if (!body) return { ok: false, error: "Pick the kind of rig: box truck, truck and trailer, van or other." };
  if (body === "other" && !t(input.body_note, 80)) return { ok: false, error: "Describe the rig (you picked Other)." };
  const machines = cleanMachines(input.machines);
  const props = machines.filter((m) => m.kind === "proportioner").length;
  const blowers = machines.filter((m) => m.kind === "blower").length;
  if (type === "foam" && !props) return { ok: false, error: "Add the proportioner on this rig (or Not on the list)." };
  if (type === "fiber" && !blowers) return { ok: false, error: "Add the blowing machine on this rig (or Not on the list)." };
  const sets = n(input.sets_day, 0.1, 50);
  const cc = n(input.cc_sets_day, 0.1, 50);
  const bags = n(input.bags_day, 1, 5000);
  const sqft = n(input.sqft_day, 50, 200000);
  if (type === "foam" && sets === null) return { ok: false, error: "Type its estimated daily output in sets (for example 2.25)." };
  if (type === "fiber" && bags === null && sqft === null) return { ok: false, error: "Type its daily output: bags of blow-in, or sq ft of batts." };
  const row = {
    name: `Truck ${truck}`.slice(0, 40),
    truck_number: truck,
    rig_type: type,
    body,
    body_note: body === "other" ? t(input.body_note, 80) : null,
    machines,
    does: type === "foam" ? ["foam_oc", "foam_cc", "foam_roof"] : type === "fiber" ? ["blown", "batt"] : ["other"],
    oc_sets_day: sets ?? 1,
    cc_sets_day: cc ?? sets ?? 2,
    bags_day: bags,
    sqft_day: sqft ?? 4000,
    proportioners: type === "foam" ? Math.max(1, Math.min(4, props)) : 0,
    notes: t(input.notes, 300) || null,
  };
  if (input.id && UUID.test(input.id)) {
    const { error } = await supabase.from("ops_rigs").update(row).eq("id", input.id);
    if (error) return { ok: false, error: needs134(error.message) };
    await syncRigMachines(supabase, ws.company.id, input.id, row.name, machines);
    revalidatePath("/ops/setup/rigs");
    return { ok: true, id: input.id };
  }
  const { count } = await supabase.from("ops_rigs").select("id", { count: "exact", head: true }).eq("company_id", ws.company.id);
  const { data, error } = await supabase
    .from("ops_rigs")
    .insert({ ...row, company_id: ws.company.id, sort: count ?? 0, color: RIG_COLORS[(count ?? 0) % RIG_COLORS.length] })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { ok: false, error: needs134(error?.message ?? "That rig didn't save.") };
  await syncRigMachines(supabase, ws.company.id, data.id, row.name, machines);
  revalidatePath("/ops/setup/rigs");
  return { ok: true, id: data.id };
}

export async function removeRigSetup(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.dispatch);
  if (!UUID.test(id)) return { ok: false, error: "Rig not found." };
  const { error } = await supabase.from("ops_rigs").update({ active: false }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/ops/setup/rigs");
  return { ok: true, id };
}

export type InstallerInput = {
  id?: string | null;
  name: string;
  email: string;
  phone: string;
  title: string;
  login_role: "crew" | "crew_lead";
  invite: boolean;
  oc_sets_day: string;
  cc_sets_day: string;
  bags_day: string;
  batt_sqft_day: string;
  pay: CrewPay;
};

/** Saves an installer (and their pay); a new one with an email gets a login invite right away. */
export async function saveInstaller(input: InstallerInput): Promise<Res> {
  const { supabase, profile, ws } = await requireOps(opsCan.manage);
  const name = t(input.name, 60);
  if (!name) return { ok: false, error: "Type the installer's name." };
  const email = t(input.email, 120).toLowerCase();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "That email doesn't look right." };
  const oc = n(input.oc_sets_day, 0.1, 50);
  const cc = n(input.cc_sets_day, 0.1, 50);
  const row = {
    name,
    email: email || null,
    phone: t(input.phone, 30) || null,
    title: t(input.title, 60) || null,
    sprays: oc !== null || cc !== null,
    oc_sets_day: oc,
    cc_sets_day: cc,
    bags_day: n(input.bags_day, 1, 5000),
    batt_sqft_day: n(input.batt_sqft_day, 50, 200000),
  };
  const pay = cleanPay(input.pay);
  if (pay.pay_type === "hourly" && pay.hourly_rate === null) return { ok: false, error: "Type their hourly rate (or pick another pay type)." };
  if (pay.pay_type !== "hourly" && !pay.rates.some((r) => r.rate > 0)) return { ok: false, error: "Add at least one row to their pay table (product, unit and rate)." };
  let id = input.id && UUID.test(input.id) ? input.id : null;
  const fresh = !id;
  if (id) {
    const { error } = await supabase.from("ops_crew").update(row).eq("id", id);
    if (error) return { ok: false, error: needs134(error.message) };
  } else {
    const { data, error } = await supabase.from("ops_crew").insert({ ...row, company_id: ws.company.id }).select("id").single<{ id: string }>();
    if (error || !data) return { ok: false, error: needs134(error?.message ?? "That installer didn't save.") };
    id = data.id;
  }
  const { error: pe } = await supabase
    .from("ops_crew_pay")
    .upsert({ crew_id: id, company_id: ws.company.id, ...pay, updated_at: new Date().toISOString() }, { onConflict: "crew_id" });
  if (pe) return { ok: false, error: needs134(pe.message) };

  // Their own login (time clock and work orders). In a private beta they sign the NDA first.
  let note: string | undefined;
  if (fresh && input.invite && email && email === profile.email.toLowerCase()) {
    // Owners often spray too: putting yourself on the installer list never touches your own login.
    note = `That's your email, so no invite went out. You keep your ${opsRoleLabel(ws.role)} login, and you're on the installer list for scheduling and pay.`;
  } else if (fresh && input.invite && email) {
    const role = input.login_role === "crew_lead" ? "crew_lead" : "crew";
    const { token, hash } = newToken();
    const { data: invId, error } = await supabase.rpc("ops_invite", { p_email: email, p_name: name, p_phone: row.phone, p_role: role, p_location: null, p_hash: hash });
    if (error) note = /already has a login|your own email/.test(error.message) ? `Saved. ${error.message}` : `Saved, but the login invite didn't go out: ${error.message}`;
    else if (!invId) note = "Saved. They already have a login, so they're on the team now.";
    else {
      const origin = await currentOrigin();
      const by = profile.full_name || profile.email;
      const { data: bco } = await supabase.from("companies").select("ops_beta").eq("id", ws.company.id).maybeSingle<{ ops_beta: boolean }>();
      const res = bco?.ops_beta
        ? await sendBetaInvite({ email, phone: row.phone, name, company: ws.brand, by, link: `${origin}/beta/${token}`, team: true })
        : await sendOpsInvite({ email, name, role, company: ws.brand, by, link: `${origin}/join/${token}`, existing: false });
      await supabase.rpc("ops_invite_sent", { p_invite: invId, p_status: res.status });
      note = res.status === "sent" ? `Login invite sent to ${email}.` : `Saved. The invite email didn't go out (${res.error ?? res.status}); send it again from Settings › Team.`;
    }
  }
  revalidatePath("/ops/setup/installers");
  return { ok: true, id, note };
}

export async function removeInstaller(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(id)) return { ok: false, error: "Installer not found." };
  const { error } = await supabase.from("ops_crew").update({ active: false }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/ops/setup/installers");
  return { ok: true, id };
}

/** The bidding yields: every open and closed cell product, and the starting value for new ones. Then the Cost HUB. */
export async function saveYields(f: FormData) {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const oc = n(f.get("oc"), 3000, 40000);
  const cc = n(f.get("cc"), 1000, 10000);
  const back = "/ops/setup/yields";
  if (oc === null || cc === null) redirect(`${back}?err=${encodeURIComponent("Type both yields in board feet per set (open cell about 16,500; closed cell about 3,700).")}`);
  await supabase.from("ops_products").update({ yield_bf: oc }).eq("company_id", ws.company.id).eq("kind", "foam_oc");
  await supabase.from("ops_products").update({ yield_bf: cc }).eq("company_id", ws.company.id).eq("kind", "foam_cc");
  const { error } = await supabase.rpc("ops_save_settings", { p_patch: { bid_yields: { oc, cc }, setup_yields_at: new Date().toISOString() } });
  if (error) redirect(`${back}?err=${encodeURIComponent(error.message)}`);
  // Yields feed the Cost HUB's foam (sq ft per set at each depth); next step is the Cost HUB.
  revalidatePath("/ops");
  redirect("/ops/setup/cost");
}
