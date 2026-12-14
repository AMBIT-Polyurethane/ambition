import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";

// /approve: customers approve orders from an emailed link without an account.
// /api/prorate/webhook (Pro Serv: checks its own signature) and /api/prorate/sync (a timer).
// /api/inventory/sync, /api/tax/reminders, /api/expenses/daily, /api/inventory/holds, /api/ops/reminders and /api/health: Vercel's timers (they check CRON_SECRET themselves).
// /lead: a contractor's public "Request a quote" form (AMBIT-OPS).
// /privacy, /terms, /quickbooks/disconnected: public pages Intuit's app listing links to.
const PUBLIC_PATHS = ["/adc", "/beta", "/pick", "/store", "/signin", "/request-access", "/forgot", "/auth", "/setup", "/approve", "/join", "/lead", "/p", "/i", "/f", "/api/forms/upload", "/api/inventory/sync", "/api/tax/reminders", "/api/expenses/daily", "/api/inventory/holds", "/api/ops/reminders", "/api/ops/qbo/webhook", "/api/ops/qbo/sync", "/api/prorate/webhook", "/api/prorate/sync", "/api/health", "/api/twilio", "/privacy", "/terms", "/quickbooks"];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    // Not configured yet: show the setup page instead of crashing.
    if (request.nextUrl.pathname !== "/setup") {
      return NextResponse.redirect(new URL("/setup", request.url));
    }
    return response;
  }

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Refreshes the session cookie if needed. Do not remove. getClaims checks the sign-in token's signature
  // right here (no trip to the sign-in server on every tap) when the project signs tokens with its own keys.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/signin";
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}
