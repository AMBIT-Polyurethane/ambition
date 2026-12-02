import "server-only";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { emailConfigured, sendEmail, wrapEmail } from "@/lib/email";
import { smsReady, textAdmins } from "@/lib/sms";
import { pushPublicKey, sendPush } from "@/lib/push";
import { siteUrl } from "@/lib/env";

// The app watching itself. Every hour (vercel.json crons -> /api/health) it checks the outside services it runs on,
// and the moment any Claude call is turned away (a bad key or no credit) it checks right then. When something goes
// down, every admin is emailed, texted (if they turned texts on) and gets a phone notification; again every 6 hours
// while it stays down; and once more when it's back. The latest results show on Admin > System status.

export type CheckKey = "claude" | "database" | "email" | "texting" | "push";
export type Check = { key: CheckKey; label: string; state: "ok" | "down" | "off" | "unknown"; detail: string; fix?: string };
type Down = { since: string; alerted_at: string; detail: string };
export type HealthState = { at: string; checks: Check[]; down: Partial<Record<CheckKey, Down>> };

const LABEL: Record<CheckKey, string> = {
  claude: "Claude AI (Ask AMBIT, BOL and receipt reading, paste an order, takeoffs)",
  database: "Database (Supabase server key)",
  email: "Email",
  texting: "Texting (Twilio)",
  push: "Phone notifications",
};
const FIX: Record<CheckKey, string> = {
  claude:
    "Anthropic Console (console.anthropic.com) > Settings > API Keys > Create Key, copy it. Check Settings > Billing has credit and auto-reload on. " +
    "Then Vercel > ambition > Settings > Environment Variables > ANTHROPIC_API_KEY > Edit, paste the new key, Save. Deployments > Redeploy the Production one.",
  database: "Vercel > ambition > Settings > Environment Variables: SUPABASE_SECRET_KEY must be the Secret key from Supabase > Project Settings > API Keys. Then Redeploy.",
  email: "Vercel > ambition > Settings > Environment Variables: check RESEND_API_KEY (Resend > API Keys). Then Redeploy.",
  texting: "Vercel > ambition > Settings > Environment Variables: check TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN (Twilio Console home page). Then Redeploy.",
  push: "Admin > Texting / notifications: the notification keys need setting up again.",
};
const REMIND_MS = 6 * 60 * 60 * 1000;
const KEY = "system_health";

const timeout = (ms: number) => AbortSignal.timeout(ms);

/** Claude: one tiny request (1 token) proves the key works and the account has credit. */
async function checkClaude(): Promise<Check> {
  const base = { key: "claude" as const, label: LABEL.claude, fix: FIX.claude };
  const key = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  if (!key) return { ...base, state: "down", detail: "ANTHROPIC_API_KEY isn't set in Vercel." };
  try {
    const url = `${(process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: "ok" }] }),
      signal: timeout(20_000),
    });
    const body = res.ok ? "" : (await res.text().catch(() => "")).slice(0, 300);
    if (res.ok) return { ...base, state: "ok", detail: "Working." };
    if (res.status === 401 || res.status === 403) return { ...base, state: "down", detail: `Anthropic turned the key away (${res.status}: ${/invalid x-api-key/i.test(body) ? "invalid key" : "not allowed"}).` };
    if (/credit balance|billing/i.test(body)) return { ...base, state: "down", detail: "The Anthropic account is out of credit." };
    // The key got through (a model name it doesn't know, or Claude is busy): not an outage of ours.
    if (res.status === 404 || res.status === 400) return { ...base, state: "ok", detail: "Key works." };
    if (res.status === 429 || res.status >= 500) return { ...base, state: "unknown", detail: `Anthropic is busy or having trouble (${res.status}).` };
    return { ...base, state: "unknown", detail: `Anthropic answered ${res.status}.` };
  } catch (e) {
    return { ...base, state: "unknown", detail: `Couldn't reach Anthropic (${String((e as Error)?.message ?? e).slice(0, 120)}).` };
  }
}

async function checkDatabase(): Promise<Check> {
  const base = { key: "database" as const, label: LABEL.database, fix: FIX.database };
  if (!serviceReady()) return { ...base, state: "down", detail: "SUPABASE_SECRET_KEY isn't set in Vercel." };
  const { error } = await serviceClient().from("app_settings").select("key").limit(1);
  return error ? { ...base, state: "down", detail: `Supabase said: ${error.message.slice(0, 160)}` } : { ...base, state: "ok", detail: "Working." };
}

async function checkEmail(): Promise<Check> {
  const base = { key: "email" as const, label: LABEL.email, fix: FIX.email };
  if (!emailConfigured()) return { ...base, state: "off", detail: "Not set up." };
  const key = (process.env.RESEND_API_KEY ?? "").trim();
  if (!key) return { ...base, state: "ok", detail: "Set up (Microsoft 365)." };
  try {
    const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${key}` }, signal: timeout(15_000) });
    if (res.ok) return { ...base, state: "ok", detail: "Working." };
    const body = (await res.text().catch(() => "")).slice(0, 300);
    // A "Sending access" key (the safer kind) may send email but not list domains: Resend says restricted_api_key.
    // That's a working key, not an outage.
    if (/restricted_api_key|restricted to only send/i.test(body)) return { ...base, state: "ok", detail: "Working (a sending-only key)." };
    if (/api key is invalid|invalid_api_key|missing_api_key/i.test(body)) return { ...base, state: "down", detail: "Resend says the key is invalid." };
    return { ...base, state: "unknown", detail: `Resend answered ${res.status}.` };
  } catch {
    return { ...base, state: "unknown", detail: "Couldn't reach Resend." };
  }
}

async function checkTexting(): Promise<Check> {
  const base = { key: "texting" as const, label: LABEL.texting, fix: FIX.texting };
  if (!smsReady()) return { ...base, state: "off", detail: "Not set up." };
  const sid = (process.env.TWILIO_ACCOUNT_SID ?? "").trim();
  const token = (process.env.TWILIO_AUTH_TOKEN ?? "").trim();
  const api = (process.env.TWILIO_API_BASE ?? "https://api.twilio.com").replace(/\/$/, "");
  try {
    const res = await fetch(`${api}/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, {
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
      signal: timeout(15_000),
    });
    if (res.ok) {
      const j = (await res.json().catch(() => ({}))) as { status?: string };
      return j.status && j.status !== "active" ? { ...base, state: "down", detail: `The Twilio account is ${j.status}.` } : { ...base, state: "ok", detail: "Working." };
    }
    if (res.status === 401 || res.status === 403) return { ...base, state: "down", detail: `Twilio turned the login away (${res.status}).` };
    return { ...base, state: "unknown", detail: `Twilio answered ${res.status}.` };
  } catch {
    return { ...base, state: "unknown", detail: "Couldn't reach Twilio." };
  }
}

async function checkPush(): Promise<Check> {
  const base = { key: "push" as const, label: LABEL.push, fix: FIX.push };
  const k = await pushPublicKey().catch(() => null);
  return k ? { ...base, state: "ok", detail: "Set up." } : { ...base, state: "off", detail: "Not set up." };
}

/** Every check, side by side. */
export async function runHealthChecks(): Promise<Check[]> {
  return Promise.all([checkClaude(), checkDatabase(), checkEmail(), checkTexting(), checkPush()]);
}

export async function loadHealth(): Promise<HealthState | null> {
  if (!serviceReady()) return null;
  const { data } = await serviceClient().from("app_settings").select("value").eq("key", KEY).maybeSingle<{ value: HealthState }>();
  return data?.value ?? null;
}

/**
 * Saves the results and alerts the admins: a check that just went down (or is still down 6 hours after the last
 * alert), and one that's back. Checks that weren't part of this run keep what they had.
 */
export async function recordHealth(checks: Check[]): Promise<HealthState | null> {
  if (!serviceReady()) return null;
  const db = serviceClient();
  const prev = (await loadHealth()) ?? { at: "", checks: [], down: {} };
  const now = new Date();
  const down: HealthState["down"] = { ...prev.down };
  const newlyDown: Check[] = [];
  const stillDown: Check[] = [];
  const back: Check[] = [];
  for (const c of checks) {
    const was = down[c.key];
    if (c.state === "down") {
      if (!was) {
        down[c.key] = { since: now.toISOString(), alerted_at: now.toISOString(), detail: c.detail };
        newlyDown.push(c);
      } else if (now.getTime() - new Date(was.alerted_at).getTime() > REMIND_MS) {
        down[c.key] = { ...was, alerted_at: now.toISOString(), detail: c.detail };
        stillDown.push(c);
      } else down[c.key] = { ...was, detail: c.detail };
    } else if (c.state === "ok" && was) {
      delete down[c.key];
      back.push(c);
    }
  }
  const merged = [...prev.checks.filter((p) => !checks.some((c) => c.key === p.key)), ...checks];
  const state: HealthState = { at: now.toISOString(), checks: merged, down };
  await db.from("app_settings").upsert({ key: KEY, value: state, updated_at: now.toISOString(), updated_by_name: "System check" });
  if (newlyDown.length || stillDown.length || back.length) await alertAdmins(newlyDown, stillDown, back, down).catch(() => null);
  return state;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

async function alertAdmins(newly: Check[], still: Check[], back: Check[], down: HealthState["down"]) {
  const db = serviceClient();
  const { data } = await db.from("profiles").select("id, email").eq("role", "admin").eq("status", "active");
  const admins = (data ?? []) as { id: string; email: string | null }[];
  const bad = [...newly, ...still];
  const link = `${siteUrl()}/admin/status`;
  const short = bad.length
    ? `AMBIT Intelligence: ${bad.map((c) => c.label.split(" (")[0]).join(", ")} ${bad.length === 1 ? "is" : "are"} DOWN. ${bad[0].detail} Fix: ${link}`
    : `AMBIT Intelligence: ${back.map((c) => c.label.split(" (")[0]).join(", ")} ${back.length === 1 ? "is" : "are"} working again.`;
  const subject = bad.length ? `DOWN: ${bad.map((c) => c.label.split(" (")[0]).join(", ")} in AMBIT Intelligence` : `Back up: ${back.map((c) => c.label.split(" (")[0]).join(", ")}`;
  const html = wrapEmail(
    bad.length ? "Something is down" : "Back up",
    `${bad
      .map(
        (c) => `<p style="margin:0 0 6px;font-size:16px;"><b style="color:#c4281b;">DOWN:</b> <b>${esc(c.label)}</b></p>
<p style="margin:0 0 6px;font-size:14px;">${esc(c.detail)} Down since ${when(down[c.key]?.since ?? new Date().toISOString())}.</p>
<p style="margin:0 0 16px;font-size:14px;color:#3f3f46;"><b>How to fix:</b> ${esc(c.fix ?? "")}</p>`,
      )
      .join("")}${back.map((c) => `<p style="margin:0 0 10px;font-size:15px;"><b style="color:#15803d;">Working again:</b> ${esc(c.label)}</p>`).join("")}
<p style="margin:16px 0 0;"><a href="${link}" style="background:#E33527;color:#fff;text-decoration:none;padding:10px 16px;border-radius:6px;font-weight:bold;display:inline-block;">Open System status</a></p>`,
  );
  const emails = admins.map((a) => a.email).filter((e): e is string => Boolean(e));
  if (emails.length && emailConfigured()) await sendEmail({ to: emails, subject, text: short, html }).catch(() => null);
  await sendPush(admins.map((a) => a.id), { title: bad.length ? "Something is down" : "Back up", body: short.replace(/^AMBIT Intelligence: /, ""), url: "/admin/status", tag: "health" }).catch(() => 0);
  if (smsReady()) await textAdmins(short).catch(() => 0);
}

let lastClaudeReport = 0;
/**
 * A Claude call was just turned away (bad key, no credit). Checks for real right away (so one odd answer
 * doesn't raise a false alarm) and alerts if it's down. At most once every 10 minutes per server.
 */
export async function claudeTurnedAway(): Promise<void> {
  if (Date.now() - lastClaudeReport < 10 * 60_000) return;
  lastClaudeReport = Date.now();
  try {
    await recordHealth([await checkClaude()]);
  } catch {
    // the alarm must never break the screen that tripped it
  }
}
