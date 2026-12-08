import "server-only";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { AMBIT_QBO, companyInfo, exchangeCode, qboEnv, qboReady, revoke, sealTokens, type QboLink } from "@/lib/ops/qbo";
import { ambitLinked, ambitLog, getAmbitLink } from "@/lib/qbo-ambit";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

/**
 * Back from Intuit's sign-in for AMBIT's own QuickBooks (0148). Read-only: this keeps the keys (encrypted) and the
 * start date, and nothing else. No invoices, customers or items are sent anywhere.
 */
export async function ambitCallback(sp: URLSearchParams, st: { c: string; u: string }, origin: string): Promise<NextResponse> {
  const go = (k: "msg" | "err", text: string) => {
    const res = NextResponse.redirect(new URL(`/admin/quickbooks?${k}=${encodeURIComponent(text)}`, origin));
    res.cookies.set("ops_qbo_nonce", "", { path: "/api/ops/qbo", maxAge: 0 });
    return res;
  };
  if (sp.get("error")) return go("err", sp.get("error") === "access_denied" ? "QuickBooks wasn't connected (No was clicked on Intuit's page)." : `Intuit said: ${sp.get("error")}`);
  const s = await getSession();
  if (!s) return NextResponse.redirect(new URL("/signin?next=/admin/quickbooks", origin));
  if (s.profile?.role !== "admin" || s.profile?.status !== "active" || st.u !== s.profile.id) return go("err", "That sign-in didn't match. Click Connect QuickBooks again.");
  if (!qboReady() || !serviceReady()) return go("err", "The QuickBooks keys aren't in Vercel yet.");
  const code = sp.get("code");
  const realm = sp.get("realmId");
  if (!code || !realm || !/^\d{1,30}$/.test(realm)) return go("err", "Intuit didn't send back a company. Click Connect QuickBooks again.");

  const db = serviceClient();
  let tokens;
  try {
    tokens = await exchangeCode(code, origin);
  } catch (e) {
    return go("err", `QuickBooks didn't connect: ${e instanceof Error ? e.message : String(e)}`);
  }
  const sealed = sealTokens(tokens);
  const before = await getAmbitLink(db);
  const env = qboEnv();
  const same = !!before && before.realm_id === realm && before.env === env;
  if (before && !same && ambitLinked(before)) await revoke(before.refresh_enc);
  const now = new Date().toISOString();
  const { error } = await db.from("ambit_qbo_link").upsert(
    {
      company_id: AMBIT_QBO,
      realm_id: realm,
      env,
      ...sealed,
      connected_by: s.profile.id,
      connected_by_name: s.profile.full_name || s.profile.email,
      connected_at: now,
      // The start date stays put when the same company reconnects; a different company (or practice → real) starts fresh.
      start_at: same && before?.start_at ? before.start_at : now,
      cdc_since: same && before?.cdc_since ? before.cdc_since : now,
      last_error: null,
      last_error_at: null,
      ...(same ? {} : { settings: {}, qbo_company: null }),
    },
    { onConflict: "company_id" },
  );
  if (error) return go("err", error.message);
  if (!same) await db.from("ambit_qbo_checks").delete().gte("id", 0);
  let name = "AMBIT's QuickBooks";
  try {
    const link = (await getAmbitLink(db)) as QboLink;
    const info = await companyInfo(db, link);
    if (info.CompanyName) {
      name = info.CompanyName;
      await db.from("ambit_qbo_link").update({ qbo_company: info.CompanyName }).eq("company_id", AMBIT_QBO);
    }
  } catch {
    // The name is nice to have; the connection works without it.
  }
  await ambitLog(db, "connect", true, `${s.profile.full_name || s.profile.email} connected ${name}${env === "sandbox" ? " (practice company)" : ""}`);
  return go("msg", `Connected to ${name}. Read-only: A.I. only reads QuickBooks. Click "Run the check" to see what doesn't match.`);
}
