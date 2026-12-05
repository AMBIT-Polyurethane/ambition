import { NextResponse, type NextRequest } from "next/server";
import { getWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { authUrl, makeState, qboReady } from "@/lib/ops/qbo";
import { currentOrigin } from "@/lib/origin";

export const dynamic = "force-dynamic";

/** "Connect QuickBooks": off to Intuit's sign-in, with a one-time state tied to this person and this workspace. */
export async function GET(req: NextRequest) {
  const s = await getWorkspace();
  const origin = await currentOrigin();
  const back = (err: string) => NextResponse.redirect(new URL(`/ops/settings/invoices?err=${encodeURIComponent(err)}`, origin));
  if (!s) return NextResponse.redirect(new URL("/signin", origin));
  if (!opsCan.billing(s.ws.role)) return back("Only the owner, the office or accounting can connect QuickBooks.");
  if (!qboReady()) return back("QuickBooks isn't switched on in the app yet.");
  const { state, nonce } = makeState(s.ws.company.id, s.profile.id);
  const res = NextResponse.redirect(authUrl(state, origin));
  res.cookies.set("ops_qbo_nonce", nonce, { httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/ops/qbo", maxAge: 20 * 60 });
  return res;
}
