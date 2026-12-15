import { notFound } from "next/navigation";
import { requireTakeoff } from "@/lib/takeoff/access";
import { DEFAULT_WORK_AREAS } from "@/lib/ops/defaults";
import { TakeoffWorkspace, type TFile, type TakeoffInfo } from "@/components/takeoff/workspace";
import type { TItem, TMark } from "@/lib/takeoff/calc";
import type { ComponentRow, SheetWithAi } from "@/lib/takeoff/ai-apply";
import { defaultPricing, laborPerSet, readPricing, type TakeoffPricing } from "@/lib/takeoff/pricing";
import { loadCostBook } from "@/lib/ops/cost-hub-server";
import { FOAM_LABOR_SET, stockCost } from "@/lib/ops/cost-hub";
import Link from "next/link";
import { FileText } from "lucide-react";
import { TopBar } from "@/components/ui";
import { QuickBidForm } from "@/components/takeoff/quick-bid";

export const metadata = { title: "Takeoff" };
export const dynamic = "force-dynamic";
// Reading a plan sheet with the AI can take a few minutes (the AI buttons run on this page).
export const maxDuration = 800;

export default async function TakeoffPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, ws, staff } = await requireTakeoff();
  const { data: t } = await supabase
    .from("takeoffs")
    // "*": the job setup and sheet sorting (0133) come along once that database update has run.
    .select("*")
    .eq("id", id)
    .maybeSingle<TakeoffInfo>();
  if (!t) notFound();
  const mine = Boolean(t.ops_company_id && ws && ws.company.id === t.ops_company_id);

  // A Quick-Bid (0164): its own screen, no plans.
  const quick = (t as { quick?: unknown }).quick;
  if (quick) {
    const tt = t as unknown as { name: string; customer: string | null; address: string | null; due_date: string | null; lead_id: string | null; ops_company_id: string | null };
    const ops = staff && ws ? (tt.ops_company_id ? "1" : "0") : null;
    const { data: cos } = tt.ops_company_id
      ? await supabase.from("ops_customers").select("name").eq("company_id", tt.ops_company_id).order("name").limit(2000)
      : await supabase.from("companies").select("name").eq("active", true).order("name").limit(2000);
    return (
      <main className="shell wide">
        <TopBar title={tt.name} back={`/takeoff${ops ? `?ops=${ops}` : ""}`} right={<Link href={`/takeoff/${id}/report`} className="btn sm dark"><FileText size={15} /> Report</Link>} />
        {sp.msg ? <div className="alert ok" role="status">{sp.msg}</div> : null}
        <QuickBidForm
          id={id}
          initial={quick}
          info={{ name: tt.name, customer: tt.customer ?? "", address: tt.address ?? "", due: tt.due_date ?? "" }}
          customers={((cos ?? []) as { name: string }[]).map((c) => c.name)}
          ops={ops}
          lead={tt.lead_id}
          then={null}
          canQuote={mine}
        />
      </main>
    );
  }

  const [{ data: files }, { data: sheets }, { data: items }, { data: marks }, { data: comps }] = await Promise.all([
    supabase.from("takeoff_files").select("id, path, file_name, size, pages").eq("takeoff_id", id).order("created_at"),
    supabase.from("takeoff_sheets").select("*").eq("takeoff_id", id).order("sort").order("page"),
    supabase.from("takeoff_items").select("*").eq("takeoff_id", id).order("sort").order("created_at"),
    supabase.from("takeoff_marks").select("id, item_id, sheet_id, points, cutout, ai, ref, note").eq("takeoff_id", id).order("created_at").range(0, 19999),
    supabase.from("takeoff_components").select("id, sheet_id, kind, code, width_ft, height_ft, qty, side, wall, label, x, y, ai, note").eq("takeoff_id", id).order("created_at").range(0, 4999),
  ]);

  // Private plan files: short-lived links only this person's browser uses.
  const fileRows = (files ?? []) as { id: string; path: string; file_name: string; size: number | null; pages: number | null }[];
  const signed = fileRows.length
    ? (await supabase.storage.from("plans").createSignedUrls(fileRows.map((f) => f.path), 60 * 60 * 12)).data ?? []
    : [];
  const withUrls: TFile[] = fileRows.map((f) => ({ ...f, url: signed.find((s) => s.path === f.path)?.signedUrl ?? null }));

  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

  // The live estimate (0135): what's saved on the takeoff, else the contractor's own products and labor rates.
  let pricing: TakeoffPricing | null = readPricing((t as { pricing?: unknown }).pricing);
  const book = mine && ws ? await loadCostBook(supabase, ws.company.id).catch(() => null) : null;
  if (!pricing && mine && ws && book?.ready) {
    // From the Cost HUB (0136): each foam's cost per set and labor per set ($475 to start).
    const first = (k: string) => book.products.find((p) => p.active && p.kind === k);
    const base = defaultPricing();
    const foam = (p: ReturnType<typeof first>, y0: number | null) => ({ yield_bf: p?.yield_bf ?? y0, material: p ? stockCost(p) : null, labor: p ? p.labor_rate ?? FOAM_LABOR_SET : null });
    pricing = { v: 1, oc: foam(first("foam_oc"), base.oc.yield_bf), cc: foam(first("foam_cc"), base.cc.yield_bf), other_sqft: null, from: "workspace" };
  }
  if (!pricing && mine && ws) {
    const { data: prods } = await supabase
      .from("ops_products")
      .select("kind, unit, cost, yield_bf, sort")
      .eq("company_id", ws.company.id)
      .in("kind", ["foam_oc", "foam_cc"])
      .eq("active", true)
      .order("sort");
    const first = (k: string) => ((prods ?? []) as { kind: string; unit: string; cost: number | null; yield_bf: number | null }[]).find((p) => p.kind === k);
    const oc = first("foam_oc");
    const cc = first("foam_cc");
    const rate = (k: string) => ws.settings.labor.find((l) => l.key === k);
    const base = defaultPricing();
    const ocY = n(oc?.yield_bf) ?? base.oc.yield_bf;
    const ccY = n(cc?.yield_bf) ?? base.cc.yield_bf;
    pricing = {
      v: 1,
      oc: { yield_bf: ocY, material: oc?.unit === "set" ? n(oc.cost) : null, labor: laborPerSet(rate("foam_oc"), ocY) },
      cc: { yield_bf: ccY, material: cc?.unit === "set" ? n(cc.cost) : null, labor: laborPerSet(rate("foam_cc"), ccY) },
      other_sqft: null,
      from: "workspace",
    };
  }

  // A takeoff AMBIT is doing for a contractor (Pro Services desk, 0168): only the desk sees the job.
  let proJob: { id: string; company: string } | null = null;
  if (staff && !t.ops_company_id) {
    const { data: pj } = await supabase
      .from("proserv_jobs")
      .select("id, company:companies(name)")
      .eq("takeoff_id", id)
      .neq("status", "cancelled")
      .limit(1)
      .maybeSingle<{ id: string; company: { name: string } | null }>();
    if (pj) proJob = { id: pj.id, company: pj.company?.name ?? "the customer" };
  }

  // Options (0169): only once the database keeps which items are Option 2, Option 3.
  const { error: optErr } = await supabase.from("takeoff_items").select("option_no").limit(1);

  return (
    <TakeoffWorkspace
      takeoff={t}
      proJob={proJob}
      options={!optErr}
      files={withUrls}
      sheets={((sheets ?? []) as SheetWithAi[]).map((s) => ({ ...s, width_pt: n(s.width_pt), height_pt: n(s.height_pt), ft_per_pt: n(s.ft_per_pt) }))}
      items={((items ?? []) as TItem[]).map((i) => ({
        ...i,
        thickness_in: n(i.thickness_in),
        height_ft: n(i.height_ft),
        pitch: n(i.pitch),
        deduct_sqft: Number(i.deduct_sqft ?? 0),
      }))}
      marks={(marks ?? []) as TMark[]}
      components={((comps ?? []) as ComponentRow[]).map((c) => ({ ...c, width_ft: n(c.width_ft), height_ft: n(c.height_ft), x: n(c.x), y: n(c.y) }))}
      staff={staff}
      workAreas={mine ? ws!.settings.work_areas : DEFAULT_WORK_AREAS}
      ops={mine}
      pricing={pricing ?? defaultPricing()}
      book={book}
    />
  );
}
