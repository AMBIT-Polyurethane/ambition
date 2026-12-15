"use server";

import { revalidatePath } from "next/cache";
import { getWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { snapshotCost } from "@/lib/proserv/desk";
import {
  ProServError, answerQuestion, createOrder, fileLinks, filesComplete, getForm, getOrder, postMessage, putIntake, syncOne, type ProjectRow, type Upload,
} from "@/lib/proserv/api";
import { cleanAnswers, formProgress, needsForm, sectionsFor, startAnswers, type Answers } from "@/lib/proserv/types";

// Pro Serv: everything the contractor does goes through AMBIT's server; the server calls the design partner.

type Fail = { ok: false; error: string; missing?: { key: string; label: string }[]; projectId?: string };
const fail = (e: unknown): Fail =>
  e instanceof ProServError ? { ok: false, error: e.message, missing: e.missing.length ? e.missing : undefined } : { ok: false, error: e instanceof Error ? e.message : String(e) };

async function who() {
  const s = await getWorkspace();
  if (!s || !opsCan.proServOrder(s.ws.role)) return null;
  if (!serviceReady()) return null;
  return s;
}

/** The project, only if it's this contractor's. */
async function own(companyId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await serviceClient().from("proserv_projects").select("*").eq("id", id).eq("company_id", companyId).maybeSingle<ProjectRow>();
  return data;
}

const FILE_OK = /^(application\/pdf|image\/(jpeg|png|heic|heif|webp|tiff))$/i;
type NewFile = { name: string; size: number; type: string };
const cleanFiles = (files: NewFile[]) =>
  (Array.isArray(files) ? files : [])
    .slice(0, 40)
    .map((f) => ({ name: String(f.name ?? "plans").slice(0, 180), size: Math.max(0, Math.round(Number(f.size) || 0)), type: String(f.type || "application/pdf") }))
    .filter((f) => f.size > 0 && f.size <= 300 * 1024 * 1024);

export type StartInput = {
  projectId?: string | null;
  offers: string[];
  planName: string;
  address: string;
  city: string;
  handing: "" | "FDL" | "FDR";
  neededBy: string;
  builder: string;
  notes: string;
  intake: Answers;
  files: NewFile[];
};

/**
 * Create New Project: AMBIT's row first (its id is the reference, so sending it again never makes a second order),
 * then the order with the partner, which hands back an upload link for each plan file.
 */
export async function startProject(input: StartInput): Promise<{ ok: true; projectId: string; uploads: Upload[] } | Fail> {
  const s = await who();
  if (!s) return { ok: false, error: "You can't order Pro Serv projects in this workspace." };
  const { ws, profile } = s;
  let form;
  try {
    form = await getForm();
  } catch (e) {
    return fail(e);
  }
  const offers = [...new Set((input.offers ?? []).filter((k) => form.offers.some((o) => o.key === k)))];
  if (!offers.length) return { ok: false, error: "Pick at least one service.", missing: [{ key: "offers", label: "Services" }] };
  const t = (v: unknown, n = 200) => String(v ?? "").trim().slice(0, n);
  const planName = t(input.planName, 120), address = t(input.address, 200), city = t(input.city, 120);
  if (!planName && !address) return { ok: false, error: "Give the plan name or the street address.", missing: [{ key: "planName", label: "Plan name or street address" }] };
  const files = cleanFiles(input.files);
  if (!files.length) return { ok: false, error: "Add the plans (a PDF plan set or photos of the pages).", missing: [{ key: "files", label: "Plans" }] };
  const sections = sectionsFor(form, offers);
  const intake = needsForm(form, offers) ? cleanAnswers(sections, startAnswers(form, input.intake)) : undefined;
  if (intake) {
    const miss = formProgress(sections, intake).missing;
    if (miss.length) return { ok: false, error: `${miss.length} ${miss.length === 1 ? "answer is" : "answers are"} still needed on the form.`, missing: miss.map((m) => ({ key: m.key, label: m.label })) };
  }
  const neededBy = /^\d{4}-\d{2}-\d{2}$/.test(input.neededBy ?? "") ? input.neededBy : undefined;
  const handing = input.handing === "FDL" || input.handing === "FDR" ? input.handing : undefined;

  const db = serviceClient();
  // AMBIT's price for each service picked (Admin > Pro Serv), kept on the project for billing.
  const { data: prices } = await db.from("proserv_prices").select("offer, name, price").in("offer", offers);
  const detail = offers.map((k) => {
    const p = (prices ?? []).find((x) => x.offer === k);
    return { offer: k, name: form.offers.find((o) => o.key === k)?.name ?? k, price: p?.price === null || p?.price === undefined ? null : Number(p.price) };
  });
  const price = detail.every((d) => d.price !== null) ? detail.reduce((a, d) => a + (d.price ?? 0), 0) : null;

  let row = input.projectId ? await own(ws.company.id, input.projectId) : null;
  if (row && row.order_id) return { ok: false, error: "This project was already sent." };
  const fields = {
    offers, plan_name: planName || null, address: address || null, city: city || null, needed_by: neededBy ?? null,
    price, price_detail: detail, updated_at: new Date().toISOString(),
  };
  if (row) {
    await db.from("proserv_projects").update(fields).eq("id", row.id);
  } else {
    const id = crypto.randomUUID();
    const { data, error } = await db
      .from("proserv_projects")
      .insert({ id, company_id: ws.company.id, reference: `ambit-${id}`, created_by: profile.id, created_by_name: profile.full_name ?? profile.email, ...fields })
      .select("*")
      .single<ProjectRow>();
    if (error) return { ok: false, error: /proserv_projects|relation|schema cache/i.test(error.message) ? "Pro Serv needs database update 0166. Ask AMBIT to run it." : error.message };
    row = data;
  }
  try {
    const r = await createOrder({
      customer: { id: ws.company.id, name: profile.full_name || profile.email, company: ws.company.name, email: profile.email, phone: profile.phone ?? undefined },
      reference: row.reference,
      offers,
      planName: planName || undefined,
      address: address || undefined,
      city: city || undefined,
      handing,
      neededBy,
      builder: t(input.builder, 120) || undefined,
      notes: t(input.notes, 4000) || undefined,
      intake,
      files,
    });
    await db.from("proserv_projects").update({ order_id: r.order.id }).eq("id", row.id);
    // What the design partner charges AMBIT for it, kept for the Pro Services desk (0168; never shown here).
    await snapshotCost(db, row.id, offers).catch(() => 0);
    await syncOne(db, row, r.order);
    revalidatePath("/ops/pro-serv");
    return { ok: true, projectId: row.id, uploads: r.uploads };
  } catch (e) {
    // The row stays a draft; sending again reuses its reference, so the partner never gets it twice.
    return { ...fail(e), projectId: row.id };
  }
}

/** After the browser sent each file to its upload link: record them on the order (the partner checks they arrived). */
export async function finishUploads(projectId: string, files: { path: string; name: string; size: number }[]): Promise<{ ok: true } | Fail> {
  const s = await who();
  if (!s) return { ok: false, error: "You can't change this project." };
  const p = await own(s.ws.company.id, projectId);
  if (!p?.order_id) return { ok: false, error: "Project not found." };
  const list = (Array.isArray(files) ? files : []).slice(0, 40).map((f) => ({ path: String(f.path), name: String(f.name).slice(0, 180), size: Math.round(Number(f.size) || 0) }));
  if (!list.length) return { ok: true };
  try {
    await filesComplete(p.order_id, list);
    revalidatePath(`/ops/pro-serv/${projectId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** More plans for a project that's already sent: upload links. */
export async function morePlanLinks(projectId: string, files: NewFile[]): Promise<{ ok: true; uploads: Upload[] } | Fail> {
  const s = await who();
  if (!s) return { ok: false, error: "You can't change this project." };
  const p = await own(s.ws.company.id, projectId);
  if (!p?.order_id) return { ok: false, error: "Project not found." };
  const list = cleanFiles(files);
  if (!list.length) return { ok: false, error: "Pick a PDF or photos (up to 300 MB each)." };
  try {
    return { ok: true, uploads: await fileLinks(p.order_id, list) };
  } catch (e) {
    return fail(e);
  }
}

/** The data collection form: saved whole (allowed until the reports are delivered). */
export async function saveForm(projectId: string, answers: Answers): Promise<{ ok: true } | Fail> {
  const s = await who();
  if (!s) return { ok: false, error: "You can't change this project." };
  const p = await own(s.ws.company.id, projectId);
  if (!p?.order_id) return { ok: false, error: "Project not found." };
  if (p.status === "delivered" || p.status === "cancelled") return { ok: false, error: "This project is closed, so the form can't change." };
  try {
    const form = await getForm();
    const sections = sectionsFor(form, p.offers);
    await putIntake(p.order_id, cleanAnswers(sections, answers ?? {}));
    revalidatePath(`/ops/pro-serv/${projectId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Answering the designer's question (the answer fills in the form; all answered, it goes back to design). */
export async function answerIt(projectId: string, questionId: string, value: unknown): Promise<{ ok: true } | Fail> {
  const s = await who();
  if (!s) return { ok: false, error: "You can't answer on this project." };
  const p = await own(s.ws.company.id, projectId);
  if (!p?.order_id) return { ok: false, error: "Project not found." };
  if (value === undefined || value === null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length)) return { ok: false, error: "Type or pick the answer first." };
  try {
    await answerQuestion(p.order_id, String(questionId).slice(0, 80), typeof value === "string" ? value.trim().slice(0, 4000) : value, s.profile.full_name || s.profile.email);
    const o = await getOrder(p.order_id);
    await syncOne(serviceClient(), p, o);
    revalidatePath("/ops/pro-serv");
    revalidatePath(`/ops/pro-serv/${projectId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** A note to the designers. */
export async function sendNote(projectId: string, text: string): Promise<{ ok: true } | Fail> {
  const s = await who();
  if (!s) return { ok: false, error: "You can't write on this project." };
  const p = await own(s.ws.company.id, projectId);
  if (!p?.order_id) return { ok: false, error: "Project not found." };
  const t = String(text ?? "").trim().slice(0, 4000);
  if (!t) return { ok: false, error: "Type a message first." };
  try {
    await postMessage(p.order_id, t, s.profile.full_name || s.profile.email);
    revalidatePath(`/ops/pro-serv/${projectId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
