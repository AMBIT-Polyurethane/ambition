import { NextResponse, type NextRequest } from "next/server";
import { recordHealth, runHealthChecks } from "@/lib/health";

// Every hour (vercel.json "crons"): checks Claude, the database, email, texting and notifications, and alerts every
// admin when one goes down (and when it's back). Vercel sends "Authorization: Bearer <CRON_SECRET>".
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const checks = await runHealthChecks();
  await recordHealth(checks);
  return NextResponse.json({ ok: !checks.some((c) => c.state === "down"), checks: checks.map((c) => ({ key: c.key, state: c.state })) });
}
