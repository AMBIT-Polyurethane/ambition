import "server-only";
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceKeys, statusOf, type Answers, type Order, type OrderSummary, type ProForm } from "@/lib/proserv/types";

// Pro Serv: the design partner's API (energy modeling, REScheck, HVAC design). Only the server talks to it: the key
// is in Vercel (PRORATE_API_KEY) and never goes to a browser. Contractors never see the partner, its name or its prices.

const BASE = () => (process.env.PRORATE_API_URL?.trim() || "https://pro-rate-two.vercel.app/api/partner/v1").replace(/\/+$/, "");
const KEY = () => process.env.PRORATE_API_KEY?.trim() || "";

export const proservReady = () => Boolean(KEY());

export class ProServError extends Error {
  status: number;
  code: string;
  missing: { key: string; label: string }[];
  constructor(status: number, code: string, message: string, missing: { key: string; label: string }[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.missing = missing;
  }
}

async function call<T>(path: string, init?: { method?: string; body?: unknown; timeoutMs?: number }): Promise<T> {
  if (!proservReady()) throw new ProServError(503, "not_set_up", "Pro Serv isn't connected yet. AMBIT is setting it up.");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init?.timeoutMs ?? 20000);
  let res: Response;
  try {
    res = await fetch(`${BASE()}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${KEY()}`, Accept: "application/json", ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: ctl.signal,
    });
  } catch (e) {
    throw new ProServError(502, "unreachable", ctl.signal.aborted ? "Pro Serv didn't answer in time. Try again in a minute." : "Pro Serv couldn't be reached. Try again in a minute.");
  } finally {
    clearTimeout(t);
  }
  const text = await res.text();
  let j: unknown = null;
  try {
    j = text ? JSON.parse(text) : null;
  } catch {
    j = null;
  }
  if (!res.ok) {
    const err = (j as { error?: { code?: string; message?: string }; missing?: { key: string; label: string }[] } | null) ?? null;
    const code = err?.error?.code ?? (res.status === 401 ? "unauthorized" : "error");
    // The key is AMBIT's business, not the contractor's: say it plainly without the details.
    const msg = res.status === 401 ? "Pro Serv's connection needs attention (AMBIT has been told). Try again later." : err?.error?.message ?? `Pro Serv said no (${res.status}).`;
    const missing = (err?.missing ?? (err?.error as { missing?: { key: string; label: string }[] } | undefined)?.missing ?? []) as { key: string; label: string }[];
    throw new ProServError(res.status, code, msg, missing);
  }
  return j as T;
}

// ---------------------------------------------------------------- the form (cached for an hour)
let formCache: { at: number; form: ProForm } | null = null;
export async function getForm(): Promise<ProForm> {
  if (formCache && Date.now() - formCache.at < 3600_000) return formCache.form;
  const f = await call<ProForm>("/form");
  const form: ProForm = { version: f.version, offers: f.offers ?? [], services: f.services ?? [], rules: f.rules ?? {}, intake: f.intake ?? [] };
  formCache = { at: Date.now(), form };
  return form;
}

// ---------------------------------------------------------------- orders
export type NewOrder = {
  customer: { id: string; name: string; company?: string; email?: string; phone?: string };
  reference: string;
  offers: string[];
  planName?: string;
  address?: string;
  city?: string;
  handing?: "FDL" | "FDR";
  neededBy?: string;
  builder?: string;
  notes?: string;
  intake?: Answers;
  files?: { name: string; size: number; type: string }[];
};
export type Upload = { name: string; path: string; uploadUrl: string; method: string; headers: Record<string, string>; expiresInSeconds: number };

const norm = <T extends OrderSummary>(o: T): T => ({ ...o, status: statusOf(o.status), services: serviceKeys(o.services), openQuestions: Number(o.openQuestions ?? 0) });

export async function createOrder(body: NewOrder) {
  const r = await call<{ order: Order; uploads?: Upload[] }>("/orders", { method: "POST", body, timeoutMs: 30000 });
  return { order: norm(r.order), uploads: r.uploads ?? [] };
}

export async function listOrders(q: { customer?: string; status?: string; updatedSince?: string; limit?: number } = {}) {
  const p = new URLSearchParams();
  if (q.customer) p.set("customer", q.customer);
  if (q.status) p.set("status", q.status);
  if (q.updatedSince) p.set("updatedSince", q.updatedSince);
  p.set("limit", String(Math.min(200, q.limit ?? 100)));
  const r = await call<{ orders?: OrderSummary[] } | OrderSummary[]>(`/orders?${p}`);
  const list = Array.isArray(r) ? r : r.orders ?? [];
  return list.map(norm);
}

export async function getOrder(id: string): Promise<Order> {
  const r = await call<{ order?: Order } & Order>(`/orders/${encodeURIComponent(id)}`);
  const o = (r.order ?? r) as Order;
  return {
    ...norm(o),
    form: o.form ?? null,
    files: { plans: o.files?.plans ?? [], reports: o.files?.reports ?? [] },
    messages: o.messages ?? [],
  };
}

export const putIntake = (id: string, intake: Answers) => call<unknown>(`/orders/${encodeURIComponent(id)}/intake`, { method: "PUT", body: { intake } });
export const answerQuestion = (id: string, questionId: string, value: unknown, name: string) =>
  call<unknown>(`/orders/${encodeURIComponent(id)}/answers`, { method: "POST", body: { questionId, value, author: { name } } });
export const postMessage = (id: string, text: string, name: string) => call<unknown>(`/orders/${encodeURIComponent(id)}/messages`, { method: "POST", body: { text, author: { name } } });
export async function fileLinks(id: string, files: { name: string; size: number; type: string }[]) {
  const r = await call<{ uploads?: Upload[] }>(`/orders/${encodeURIComponent(id)}/files`, { method: "POST", body: { files } });
  return r.uploads ?? [];
}
export const filesComplete = (id: string, files: { path: string; name: string; size: number }[]) =>
  call<unknown>(`/orders/${encodeURIComponent(id)}/files/complete`, { method: "POST", body: { files } });

// ---------------------------------------------------------------- webhook signature
/** X-ProRate-Signature: "sha256=<hex>", an HMAC SHA-256 of the raw body with the webhook secret. */
export function webhookOk(raw: string, header: string | null): boolean {
  const secret = process.env.PRORATE_WEBHOOK_SECRET?.trim();
  if (!secret || !header) return false;
  const want = Buffer.from("sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.trim());
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// ---------------------------------------------------------------- keeping AMBIT's side in step
export type ProjectRow = {
  id: string; company_id: string; reference: string; order_id: string | null; offers: string[]; plan_name: string | null; address: string | null; city: string | null;
  needed_by: string | null; status: string; status_step: number; open_questions: number; price: number | null; price_detail: { offer: string; name: string; price: number | null }[];
  billed_at: string | null; billed_by_name: string | null; bill_note: string | null; created_by: string | null; created_by_name: string | null;
  created_at: string; updated_at: string; partner_updated: string | null; delivered_at: string | null; synced_at: string | null;
};

/**
 * One order from the partner onto AMBIT's row: status, questions, delivered. Says what changed, so the people
 * at the contractor can be told (a question, reports ready).
 */
export async function syncOne(db: SupabaseClient, row: Pick<ProjectRow, "id" | "status" | "open_questions" | "company_id">, o: OrderSummary) {
  const st = statusOf(o.status);
  const open = Number(o.openQuestions ?? 0);
  const patch: Record<string, unknown> = {
    status: st.key in { submitted: 1, needs_info: 1, in_design: 1, review: 1, delivered: 1, cancelled: 1 } ? st.key : row.status,
    status_step: st.step,
    open_questions: open,
    partner_updated: o.updatedAt ?? null,
    delivered_at: o.deliveredAt ?? null,
    synced_at: new Date().toISOString(),
  };
  if (patch.status !== row.status || open !== row.open_questions) patch.updated_at = new Date().toISOString();
  await db.from("proserv_projects").update(patch).eq("id", row.id);
  return {
    newQuestion: open > row.open_questions || (st.key === "needs_info" && row.status !== "needs_info"),
    delivered: st.key === "delivered" && row.status !== "delivered",
    status: st,
  };
}
