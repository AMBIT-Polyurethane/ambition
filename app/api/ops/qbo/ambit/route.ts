import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { AMBIT_QBO, authUrl, makeState, qboReady } from "@/lib/ops/qbo";
import { currentOrigin } from "@/lib/origin";

export const dynamic = "force-dynamic";

/**
 * Admin › QuickBooks › "Connect QuickBooks": off to Intuit's sign-in for AMBIT's own QuickBooks (0148). Whoever is
 * at the keyboard signs in on Intuit's page as a QuickBooks admin (Al). Intuit sends them back to the same callback
 * the contractors use; the state says it's AMBIT's.
 */
export async function GET(req: NextRequest) {
  const origin = await currentOrigin();
  const s = await getSession();
  if (!s) return NextResponse.redirect(new URL("/signin?next=/admin/quickbooks", origin));
  const back = (err: string) => NextResponse.redirect(new URL(`/admin/quickbooks?err=${encodeURIComponent(err)}`, origin));
  if (s.profile?.role !== "admin" || s.profile?.status !== "active") return back("Only A.I. admins can connect AMBIT's QuickBooks.");
  if (!qboReady()) return back("The QuickBooks keys aren't in Vercel yet.");
  const { state, nonce } = makeState(AMBIT_QBO, s.profile.id);
  const res = NextResponse.redirect(authUrl(state, origin));
  res.cookies.set("ops_qbo_nonce", nonce, { httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/ops/qbo", maxAge: 20 * 60 });
  return res;
}
