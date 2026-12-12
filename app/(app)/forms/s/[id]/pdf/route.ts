import { NextResponse } from "next/server";
import { getSession, isEmployee } from "@/lib/session";
import { str, type Data } from "@/lib/forms/engine";
import { SPECS } from "@/lib/forms/specs";
import { STATUS_LABEL, type Sub } from "@/lib/forms/load";
import { formPdfName, renderFormPdf } from "@/lib/forms/pdf";
import { open } from "@/lib/forms/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One in-app form as a PDF (anyone at AMBIT who can open the form). ?bank=1 prints the bank account number in full, for
 * a bank reference: admins and Accounting (credit_check) only. Every other private number stays masked.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await getSession();
  if (!s) return NextResponse.redirect(new URL(`/signin?next=${encodeURIComponent(`/forms/s/${id}/pdf`)}`, req.url));
  if (!s.profile || s.profile.status !== "active" || !isEmployee(s.profile)) return new NextResponse("Not allowed", { status: 403 });
  if (!/^\d+$/.test(id)) return new NextResponse("Not found", { status: 404 });
  // The signed-in person's own access decides (RLS): theirs, or a form they review.
  const { data } = await s.supabase.from("form_submissions").select("*").eq("id", Number(id)).maybeSingle();
  if (!data) return new NextResponse("Not found", { status: 404 });
  const sub = data as Sub;
  const spec = SPECS[sub.form_key];
  if (!spec) return new NextResponse("Not found", { status: 404 });
  const d = sub.data as Data;
  const ids = spec.steps.flatMap((st) => st.fields).filter((f) => f.t === "staff" || f.t === "customer").map((f) => str(d[f.k])).filter((v) => /^[0-9a-f-]{36}$/i.test(v));
  const [{ data: people }, { data: cos }] = await Promise.all([
    ids.length ? s.supabase.from("profiles").select("id, full_name, email").in("id", ids) : Promise.resolve({ data: [] }),
    ids.length ? s.supabase.from("companies").select("id, name").in("id", ids) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map<string, string>([
    ...((people ?? []) as { id: string; full_name: string | null; email: string }[]).map((p) => [p.id, p.full_name || p.email] as [string, string]),
    ...((cos ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name] as [string, string]),
  ]);
  let reveal: Record<string, string> | undefined;
  const wantsBank = new URL(req.url).searchParams.get("bank") === "1";
  if (wantsBank && !(s.profile.role === "admin" || (s.profile.perms ?? []).includes("credit_check"))) return new NextResponse("Only admins and Accounting can print the full bank account number.", { status: 403 });
  if (wantsBank) {
    const bankKeys = spec.steps.flatMap((st) => st.fields).filter((f) => f.t === "secret" && f.kind === "bank").map((f) => f.k);
    let kept: Record<string, string> = {};
    try { kept = open((data as { secrets: string | null }).secrets); } catch { kept = {}; }
    reveal = Object.fromEntries(bankKeys.filter((k) => kept[k]).map((k) => [k, kept[k]]));
  }
  const pdf = await renderFormPdf({
    spec, data: d, ref: sub.ref_no, id: sub.id, status: sub.status, statusLabel: (STATUS_LABEL[sub.status] ?? STATUS_LABEL.submitted).label,
    submittedName: sub.submitted_name, submittedAt: sub.submitted_at, decidedBy: sub.decided_by_name, decidedAt: sub.decided_at, decisionNote: sub.decision_note, names, reveal,
  });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${formPdfName(spec.title, sub.ref_no, str(d.company_name))}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
