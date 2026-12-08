"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import { AMBIT_QBO, revoke } from "@/lib/ops/qbo";
import { ambitLinked, ambitLog, getAmbitLink, runAmbitCheck, suffixMapOf } from "@/lib/qbo-ambit";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

const back = (k: "msg" | "err", text: string): never => redirect(`/admin/quickbooks?${k}=${encodeURIComponent(text)}`);

/** "Run the check": read QuickBooks and A.I., keep what doesn't match. Changes nothing in either one. */
export async function runCheck() {
  const { profile } = await requireAdmin();
  if (!serviceReady()) back("err", "The app's server key isn't set.");
  const res = await runAmbitCheck(serviceClient(), profile.full_name || profile.email);
  revalidatePath("/admin/quickbooks");
  if (!res.ok) back("err", `The check didn't finish: ${res.error}`);
  back("msg", "Check finished. Everything below is as of right now.");
}

/** The admin's answers to "which location is OKC / FL02 / …", then the check again with them. */
export async function saveLocations(form: FormData) {
  const { profile } = await requireAdmin();
  const db = serviceClient();
  const link = await getAmbitLink(db);
  if (!ambitLinked(link)) back("err", "QuickBooks isn't connected.");
  const map = suffixMapOf(link);
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("sfx_") || typeof v !== "string") continue;
    const suffix = k.slice(4).toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(suffix)) continue;
    if (v === "?") delete map[suffix];
    else map[suffix] = v === "-" ? "" : v;
  }
  const settings = { ...((link!.settings as Record<string, unknown>) ?? {}), suffixes: map };
  const { error } = await db.from("ambit_qbo_link").update({ settings }).eq("company_id", AMBIT_QBO);
  if (error) back("err", error.message);
  const res = await runAmbitCheck(db, profile.full_name || profile.email);
  revalidatePath("/admin/quickbooks");
  if (!res.ok) back("err", `Saved, but the check didn't finish: ${res.error}`);
  back("msg", "Locations saved and the check ran again.");
}

/** Disconnect: Intuit forgets the keys, A.I. forgets them too. The last check stays for reference. */
export async function disconnect() {
  const { profile } = await requireAdmin();
  const db = serviceClient();
  const link = await getAmbitLink(db);
  if (link?.refresh_enc) await revoke(link.refresh_enc);
  await db.from("ambit_qbo_link").update({ access_enc: null, refresh_enc: null, access_expires_at: null }).eq("company_id", AMBIT_QBO);
  await ambitLog(db, "disconnect", true, `${profile.full_name || profile.email} disconnected QuickBooks`);
  revalidatePath("/admin/quickbooks");
  back("msg", "QuickBooks is disconnected. Nothing in QuickBooks changed.");
}
