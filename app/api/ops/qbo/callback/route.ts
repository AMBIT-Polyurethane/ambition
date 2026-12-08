import { NextResponse, type NextRequest } from "next/server";
import { getWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { AMBIT_QBO, companyInfo, exchangeCode, getLink, linked, log, qboEnv, qboReady, readState, revoke, sealTokens, type QboLink } from "@/lib/ops/qbo";
import { ambitCallback } from "./ambit";
import { currentOrigin } from "@/lib/origin";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Back from Intuit's sign-in: check it's the same person and workspace, keep the keys (encrypted), say hello. */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const origin = await currentOrigin();
  const go = (k: "msg" | "err", text: string) => {
    const res = NextResponse.redirect(new URL(`/ops/settings/invoices?${k}=${encodeURIComponent(text)}`, origin));
    res.cookies.set("ops_qbo_nonce", "", { path: "/api/ops/qbo", maxAge: 0 });
    return res;
  };
  // AMBIT's own QuickBooks (Admin › QuickBooks) comes back here too; its state says so.
  const mine = readState(sp.get("state"), req.cookies.get("ops_qbo_nonce")?.value ?? null);
  if (mine?.c === AMBIT_QBO) return ambitCallback(sp, mine, origin);
  if (sp.get("error")) return go("err", sp.get("error") === "access_denied" ? "QuickBooks wasn't connected (you said no on Intuit's page)." : `Intuit said: ${sp.get("error")}`);
  const s = await getWorkspace();
  if (!s) return NextResponse.redirect(new URL("/signin", origin));
  if (!opsCan.billing(s.ws.role)) return go("err", "Only the owner, the office or accounting can connect QuickBooks.");
  if (!qboReady() || !serviceReady()) return go("err", "QuickBooks isn't switched on in the app yet.");
  const st = readState(sp.get("state"), req.cookies.get("ops_qbo_nonce")?.value ?? null);
  if (!st || st.c !== s.ws.company.id || st.u !== s.profile.id) return go("err", "That sign-in ran out or didn't match. Tap Connect QuickBooks again.");
  const code = sp.get("code");
  const realm = sp.get("realmId");
  if (!code || !realm || !/^\d{1,30}$/.test(realm)) return go("err", "Intuit didn't send back a company. Tap Connect QuickBooks again.");

  const db = serviceClient();
  const companyId = s.ws.company.id;
  let tokens;
  try {
    tokens = await exchangeCode(code, origin);
  } catch (e) {
    return go("err", `QuickBooks didn't connect: ${e instanceof Error ? e.message : String(e)}`);
  }
  const sealed = sealTokens(tokens);

  // One QuickBooks company, one AMBIT-OPS workspace.
  const { data: other } = await db.from("ops_qbo_links").select("company_id, refresh_enc").eq("realm_id", realm).neq("company_id", companyId).maybeSingle();
  if (other?.refresh_enc) {
    await revoke(sealed.refresh_enc);
    return go("err", "That QuickBooks company is already connected to another AMBIT-OPS workspace.");
  }
  if (other) await db.from("ops_qbo_links").delete().eq("company_id", other.company_id as string);

  // A different QuickBooks company than before: what was matched to the old one doesn't apply any more.
  const before = await getLink(db, companyId);
  if (before && before.realm_id !== realm) {
    await db.from("ops_qbo_map").delete().eq("company_id", companyId);
    await db.from("ops_invoices").update({ qbo_id: null, qbo_sync: "off", qbo_error: null, qbo_pay_link: null }).eq("company_id", companyId).not("qbo_sync", "is", null);
    await db.from("ops_payments").update({ qbo_id: null, qbo_sync: "off", qbo_error: null }).eq("company_id", companyId).eq("source", "ops");
    if (linked(before)) await revoke(before.refresh_enc);
  }
  const now = new Date().toISOString();
  const row = {
    company_id: companyId,
    realm_id: realm,
    env: qboEnv(),
    ...sealed,
    connected_by: s.profile.id,
    connected_by_name: s.profile.full_name || s.profile.email,
    connected_at: now,
    cdc_since: before && before.realm_id === realm && before.cdc_since ? before.cdc_since : now,
    last_error: null,
    last_error_at: null,
    ...(before && before.realm_id !== realm ? { income_account: null, income_account_name: null, settings: {} } : {}),
  };
  const { error } = await db.from("ops_qbo_links").upsert(row, { onConflict: "company_id" });
  if (error) return go("err", error.message);
  // Invoices sent before this connection may already be in QuickBooks (typed in by hand): leave them out unless
  // someone says otherwise (Settings › "Send them to QuickBooks", or "Send it to QuickBooks" on one invoice).
  await db.from("ops_invoices").update({ qbo_sync: "off", qbo_error: null }).eq("company_id", companyId).is("qbo_id", null).in("qbo_sync", ["pending", "error"]);
  await db.from("ops_payments").update({ qbo_sync: "off", qbo_error: null }).eq("company_id", companyId).eq("source", "ops").is("qbo_id", null).in("qbo_sync", ["pending", "error"]);
  let name = "your QuickBooks company";
  try {
    const link = (await getLink(db, companyId)) as QboLink;
    const info = await companyInfo(db, link);
    if (info.CompanyName) {
      name = info.CompanyName;
      await db.from("ops_qbo_links").update({ qbo_company: info.CompanyName }).eq("company_id", companyId);
    }
  } catch {
    // The name is nice to have; the connection works without it.
  }
  await log(db, companyId, "connect", true, `${s.profile.full_name || s.profile.email} connected ${name}`);
  return go("msg", `Connected to ${name}. Invoices you send from now on go to QuickBooks.`);
}
