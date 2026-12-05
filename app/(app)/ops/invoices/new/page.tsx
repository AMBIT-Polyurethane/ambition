import Link from "next/link";
import { ChevronRight, CircleAlert, Plus, Search } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { dateShort } from "@/lib/format";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { startInvoice } from "../actions";

export const metadata = { title: "New invoice" };
export const dynamic = "force-dynamic";

/** Most invoices start from a job (its Billing card). This page is for extra work, service calls, or anything else. */
export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.billing);
  const q = (sp.q ?? "").trim().replace(/[\\%_,()]/g, " ").slice(0, 80);
  const [{ data: jobs }, { data: custs }] = await Promise.all([
    supabase.from("ops_jobs").select("id, number, title, status, sold_total, created_at, customer:ops_customers(name)").eq("company_id", ws.company.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(8),
    q ? supabase.from("ops_customers").select("id, name, email, phone, jobs:ops_jobs(id, number, title, status)").eq("company_id", ws.company.id).ilike("name", `%${q}%`).order("name").limit(20) : Promise.resolve({ data: [] }),
  ]);
  const J = (jobs ?? []) as unknown as { id: string; number: number; title: string | null; status: string; sold_total: number | null; created_at: string; customer: { name: string } | null }[];
  const C = (custs ?? []) as unknown as { id: string; name: string; email: string | null; phone: string | null; jobs: { id: string; number: number; title: string | null; status: string }[] }[];
  return (
    <main className="shell">
      <TopBar title="New invoice" back="/ops/invoices" />
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}

      {J.length ? (
        <section className="col" style={{ gap: 8 }}>
          <div className="eyebrow">Bill a job (deposit, progress, the rest, or a pay application)</div>
          <div className="list">
            {J.map((j) => (
              <Link key={j.id} href={`/ops/jobs/${j.id}`} className="item">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="t ellipsis">{j.customer?.name ?? "Customer"}{j.title ? <span className="faint"> · {j.title}</span> : null}</div>
                  <div className="s">Job #{j.number} · sold {dateShort(j.created_at)}{j.status === "done" ? " · finished" : ""}</div>
                </div>
                <ChevronRight size={18} className="chev" />
              </Link>
            ))}
          </div>
          <span className="tiny faint">Opens the job. Its Billing card makes the invoice from what was sold.</span>
        </section>
      ) : null}

      <section className="col" style={{ gap: 8 }}>
        <div className="eyebrow">Or a blank invoice for a customer (extra work, a service call)</div>
        <form className="search" action="/ops/invoices/new">
          <Search size={18} />
          <input className="input" type="search" name="q" defaultValue={q} placeholder="Customer name" aria-label="Find the customer" autoFocus={!J.length} />
        </form>
        {q && !C.length ? <div className="card small muted">No customer by that name. Add them under Customers first.</div> : null}
        {C.map((c) => (
          <form key={c.id} action={startInvoice} className="card row wrap" style={{ gap: 10, alignItems: "center" }}>
            <input type="hidden" name="customer_id" value={c.id} />
            <span className="col tight grow" style={{ minWidth: 0 }}>
              <b className="ellipsis">{c.name}</b>
              <span className="tiny faint ellipsis">{[c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone on file"}</span>
            </span>
            {c.jobs?.filter((j) => j.status !== "cancelled").length ? (
              <select className="input sm" name="job_id" defaultValue="" aria-label="Which job (optional)" style={{ maxWidth: 220 }}>
                <option value="">Not for a job</option>
                {c.jobs.filter((j) => j.status !== "cancelled").map((j) => <option key={j.id} value={j.id}>Job #{j.number}{j.title ? ` ${j.title}` : ""}</option>)}
              </select>
            ) : null}
            <Submit className="btn sm" pendingText="Starting…"><Plus size={15} /> Start it</Submit>
          </form>
        ))}
      </section>
    </main>
  );
}
