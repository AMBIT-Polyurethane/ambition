import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { PrintButton } from "@/components/print-button";
import { NDA_TITLE, ndaSections } from "@/lib/ops/nda";

export const metadata = { title: "Signed beta NDA" };
export const dynamic = "force-dynamic";

/** One signed AMBIT-OPS beta NDA, as signed (admins only). Print or save it as a PDF. */
export default async function NdaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  const { data: n } = await supabase.from("ops_nda_signatures").select("*").eq("id", id).maybeSingle();
  if (!n) notFound();
  const when = new Date(n.signed_at as string).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "long", timeStyle: "short" }) + " Central";
  const company = (n.company_name as string) ?? "the Company";
  return (
    <main className="shell">
      <div className="no-print">
        <TopBar title="Signed beta NDA" back="/admin/ops" />
        <div className="row" style={{ gap: 8, marginBottom: 12 }}><PrintButton label="Print / save PDF" /></div>
      </div>
      <article className="paper nda-paper">
        <div className="paper-brand">AMBIT <span>POLYURETHANE</span> <i>CONFIDENTIAL · SIGNED COPY</i></div>
        <h1>{NDA_TITLE}</h1>
        <div className="paper-sub">Version {n.nda_version as string} · {company}</div>
        {ndaSections(company).map((s) => (
          <section key={s.h}>
            <h2>{s.h}</h2>
            {s.p.map((p, i) => <p key={i}>{p}</p>)}
          </section>
        ))}
        <div className="nda-sigblock">
          <img src={n.signature_png as string} alt={`Signature of ${n.full_name as string}`} />
          <dl className="paper-kv">
            <dt>Name</dt><dd>{n.full_name as string}</dd>
            <dt>Title</dt><dd>{(n.title as string) || "—"}</dd>
            <dt>Company</dt><dd>{company}</dd>
            <dt>Email</dt><dd>{n.email as string}</dd>
            <dt>Signed</dt><dd>{when}</dd>
            <dt>From</dt><dd>{[n.ip, n.user_agent].filter(Boolean).join(" · ") || "—"}</dd>
            <dt>Record</dt><dd>{n.id as string} · text fingerprint {(n.nda_sha256 as string).slice(0, 16)}…</dd>
          </dl>
        </div>
      </article>
    </main>
  );
}
