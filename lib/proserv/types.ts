// Pro Serv (AMBIT-OPS): the shapes the design partner's API sends, and the rules for drawing its form.
// Client-safe: no keys or server calls here (those are in lib/proserv/api.ts).

export type Option = { value: string; label: string };
export type ShowWhen = { field: string; is?: unknown; not?: unknown };
export type Field = {
  key: string;
  label: string;
  question?: string;
  kind: "choice" | "multi" | "number" | "text" | "systems" | string;
  required?: boolean;
  options?: Option[];
  presets?: Option[];
  allowOther?: boolean;
  unsure?: Option | null;
  help?: string;
  info?: { title?: string; body?: string } | null;
  defaultValue?: unknown;
  showWhen?: ShowWhen | null;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  suggestions?: string[];
  locations?: string[];
};
export type Section = { key: string; title: string; equipment?: boolean; fields: Field[] };
export type Offer = { key: string; name: string; description?: string; services: string[] };
export type ServiceInfo = { key: string; name: string; description?: string };
export type ProForm = { version?: string; offers: Offer[]; services: ServiceInfo[]; rules?: Record<string, string>; intake: Section[] };

export type Answers = Record<string, unknown>;
export type Status = { key: string; label: string; step: number };
export type FileRef = { id: string; name: string; size?: number; url?: string; createdAt?: string };
export type Question = { open: boolean; answer?: unknown; field?: Field | null };
export type Msg = { id: string; at: string; kind: "message" | "question" | "event" | string; from: "designer" | "customer" | "system" | string; author?: string | null; text?: string | null; file?: FileRef | null; question?: Question | null };
export type OrderSummary = {
  id: string; reference?: string | null; customer?: { id?: string; name?: string; company?: string } | null; status: Status;
  services: string[]; planName?: string | null; address?: string | null; city?: string | null; neededBy?: string | null; dueDate?: string | null;
  deliveredAt?: string | null; createdAt?: string | null; updatedAt?: string | null; openQuestions?: number;
};
export type Order = OrderSummary & {
  form: { answers: Answers; missing: { key: string; label: string }[] } | null;
  files: { plans: FileRef[]; reports: FileRef[] };
  openQuestions: number;
  messages: Msg[];
  handing?: string | null; builder?: string | null; notes?: string | null;
};

export const STATUSES: Record<string, { label: string; step: number; say: string }> = {
  submitted: { label: "Submitted", step: 1, say: "We got it. The plans get checked next." },
  needs_info: { label: "Needs your answer", step: 2, say: "There's a question for you below." },
  in_design: { label: "In design", step: 2, say: "Being designed." },
  review: { label: "In review", step: 3, say: "Being checked." },
  delivered: { label: "Delivered", step: 4, say: "Your reports are ready to download." },
  cancelled: { label: "Cancelled", step: 0, say: "Closed." },
  draft: { label: "Not sent", step: 0, say: "This project wasn't sent." },
};
export const STEPS = ["Submitted", "Plans checked", "In design", "Delivered"];
export const OFFER_NAMES: Record<string, string> = { rescheck: "REScheck", iecc: "IECC Energy Performance", manual_j: "Manual J", manual_jsd: "Manual J, S & D" };

/** The status, whether it came as a key ("in_design") or an object ({ key, label, step }). */
export function statusOf(s: unknown): Status {
  if (s && typeof s === "object") {
    const o = s as Partial<Status>;
    const k = String(o.key ?? "submitted");
    return { key: k, label: String(o.label ?? STATUSES[k]?.label ?? k), step: Number(o.step ?? STATUSES[k]?.step ?? 1) };
  }
  const k = String(s ?? "submitted");
  return { key: k, label: STATUSES[k]?.label ?? k, step: STATUSES[k]?.step ?? 1 };
}

/** The services on an order, as keys whether they came as keys or { key }. */
export const serviceKeys = (s: unknown): string[] =>
  Array.isArray(s) ? s.map((x) => (x && typeof x === "object" ? String((x as { key?: string }).key ?? "") : String(x))).filter(Boolean) : [];

// ---------------------------------------------------------------- picking services
/** Manual J and Manual J, S & D can't both be picked: ticking one unticks the other. */
export function toggleOffer(form: ProForm, picked: string[], key: string): string[] {
  if (picked.includes(key)) return picked.filter((k) => k !== key);
  const isJ = (k: string) => (form.offers.find((o) => o.key === k)?.services ?? []).includes("manual_j");
  const next = isJ(key) ? picked.filter((k) => !isJ(k)) : picked;
  return [...next, key];
}
export const servicesOf = (form: ProForm, picked: string[]) => [...new Set(picked.flatMap((k) => form.offers.find((o) => o.key === k)?.services ?? []))];
/** The data collection form is needed for Manual J (either offer). */
export const needsForm = (form: ProForm, picked: string[]) => servicesOf(form, picked).includes("manual_j");
/** The equipment sections (Equipment, Ducts and Grilles) only for Manual J, S & D. */
export const needsEquipment = (form: ProForm, picked: string[]) => {
  const s = servicesOf(form, picked);
  return s.includes("manual_s") || s.includes("manual_d");
};

// ---------------------------------------------------------------- the data collection form
const same = (a: unknown, b: unknown) => (Array.isArray(b) ? b.some((x) => String(x) === String(a)) : String(a) === String(b));
/** showWhen: only show (and require) a field when another answer is (or isn't) a value. */
export function shown(f: Field, answers: Answers): boolean {
  const w = f.showWhen;
  if (!w || !w.field) return true;
  const v = answers[w.field];
  if ("is" in w && w.is !== undefined) return v !== undefined && v !== null && v !== "" && same(v, w.is);
  if ("not" in w && w.not !== undefined) return !same(v, w.not);
  return true;
}
export const sectionsFor = (form: ProForm, picked: string[]) =>
  needsForm(form, picked) ? form.intake.filter((s) => !s.equipment || needsEquipment(form, picked)) : [];

export function answered(f: Field, v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "number") return Number.isFinite(v);
  return true;
}

/** Fields shown in these sections, and which required ones aren't answered. */
export function formProgress(sections: Section[], answers: Answers) {
  let total = 0, done = 0;
  const missing: { key: string; label: string; section: string }[] = [];
  for (const s of sections) {
    for (const f of s.fields) {
      if (!shown(f, answers)) continue;
      total++;
      if (answered(f, answers[f.key])) done++;
      else if (f.required && !s.equipment) missing.push({ key: f.key, label: f.label, section: s.title });
    }
  }
  return { total, done, missing };
}

/** The starting answers: each field's defaultValue. */
export function startAnswers(form: ProForm, have?: Answers | null): Answers {
  const a: Answers = {};
  for (const s of form.intake) for (const f of s.fields) if (f.defaultValue !== undefined && f.defaultValue !== null) a[f.key] = f.defaultValue;
  return { ...a, ...(have ?? {}) };
}

/** Only the answers for fields that are showing (hidden ones aren't sent). */
export function cleanAnswers(sections: Section[], answers: Answers): Answers {
  const out: Answers = {};
  for (const s of sections) for (const f of s.fields) if (shown(f, answers) && answered(f, answers[f.key])) out[f.key] = answers[f.key];
  return out;
}

export type SystemRow = { serves: string; zones: number; zoneNames: string; location: string };

export const money = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }));
export const fileSize = (b?: number) => (!b ? "" : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
