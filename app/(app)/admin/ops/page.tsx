import Link from "next/link";
import { Blocks, CircleAlert, CircleCheck, FileSignature, FlaskConical, ScreenShare, Send } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { ConfirmSubmit, Submit } from "@/components/forms";
import { dateShort } from "@/lib/format";
import { createDemo, deleteDemo, fillDemo, turnBackOn, turnOff, viewAsContractor } from "./actions";
import { TurnOnForm } from "./turn-on-form";
import { CustomerSearch } from "./customer-search";
import { PartnerRequests, type PartnerRequest } from "./partner-requests";
import { CHALLENGE, postsThisMonth, type BetaPost } from "@/lib/ops/beta-posts";

export const metadata = { title: "AMBIT-OPS workspaces" };
export const dynamic = "force-dynamic";

type Co = { id: string; name: string; account_no: string | null; city: string | null; state: string | null; ops_enabled: boolean; ops_demo: boolean; ops_enabled_at: string | null; ops_support_until: string | null };

export default async function AdminOpsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireAdmin();
  const q = (sp.q ?? "").trim().slice(0, 80);
  const [{ data: on }, picked] = await Promise.all([
    supabase.from("companies").select("id, name, account_no, city, state, ops_enabled, ops_demo, ops_enabled_at, ops_support_until, ops_settings").not("ops_enabled_at", "is", null).order("name"),
    sp.c ? supabase.from("companies").select("id, name, account_no, city, state, ops_enabled, ops_demo, ops_enabled_at, ops_support_until, contact_name, email, phone").eq("id", sp.c).maybeSingle<Co & { contact_name: string | null; email: string | null; phone: string | null }>() : Promise.resolve({ data: null }),
  ]);
  const workspaces = (on ?? []) as Co[];
  // Distributors asking for AMBIT-OPS for their contractors (0139); only the partner viewer sees them.
  const { data: queue } = await supabase.rpc("partner_ops_queue");
  const requests = (Array.isArray(queue) ? queue : []) as PartnerRequest[];
  // Private beta (0131): which workspaces are in it, and the signed NDAs. Quiet until database update 0131 has run.
  const [betaRes, ndaRes, betaPick] = await Promise.all([
    supabase.from("companies").select("id").eq("ops_beta", true),
    supabase.from("ops_nda_signatures").select("id, full_name, title, email, company_name, signed_at").order("signed_at", { ascending: false }).limit(60),
    sp.b ? supabase.from("companies").select("id, name, contact_name, email, phone").eq("id", sp.b).maybeSingle<{ id: string; name: string; contact_name: string | null; email: string | null; phone: string | null }>() : Promise.resolve({ data: null }),
  ]);
  const betaIds = new Set(((betaRes.error ? [] : betaRes.data) ?? []).map((r) => r.id as string));
  type Nda = { id: string; full_name: string; title: string | null; email: string; company_name: string | null; signed_at: string };
  const ndas = ((ndaRes.error ? [] : ndaRes.data) ?? []) as Nda[];
  const { data: betaLogins } = betaPick.data
    ? await supabase.from("profiles").select("id, full_name, email, phone").eq("company_id", betaPick.data.id).eq("role", "customer").order("full_name")
    : { data: [] };
  const ids = workspaces.map((c) => c.id);
  const [{ data: team }, { data: logins }] = await Promise.all([
    ids.length ? supabase.from("profiles").select("company_id, full_name, email, ops_role").in("company_id", ids).not("ops_role", "is", null) : Promise.resolve({ data: [] }),
    picked.data ? supabase.from("profiles").select("id, full_name, email, phone").eq("company_id", picked.data.id).eq("role", "customer").order("full_name") : Promise.resolve({ data: [] }),
  ]);
  type T = { company_id: string; full_name: string | null; email: string; ops_role: string };
  const members = (team ?? []) as T[];
  const now = Date.now();
  const supportOpen = (c: Co) => c.ops_demo || (!!c.ops_support_until && Date.parse(c.ops_support_until) > now);

  return (
    <main className="shell wide">
      <TopBar title="AMBIT-OPS workspaces" back="/admin" right={<Link href="/ops/board" className="btn sm dark">Beta community board</Link>} />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}
      <p className="muted small" style={{ margin: 0 }}>
        Each contractor gets their own private workspace. <b>View as contractor</b> opens it right away when its owner has &ldquo;Let AMBIT help&rdquo; on (or it&apos;s a demo). Otherwise it asks them with a pop-up on their AMBIT-OPS screen, for example on a Zoom call: their owner or office manager taps Allow, and you both work in it live until either of you ends it. Every visit shows in their log.
      </p>

      {requests.length ? <PartnerRequests rows={requests} /> : null}

      <section className="section">
        <div className="eyebrow">Workspaces ({workspaces.length})</div>
        {workspaces.length === 0 ? (
          <div className="card muted small center">No contractor has AMBIT-OPS yet. Turn it on below, or start a demo.</div>
        ) : (
          <div className="list">
            {workspaces.map((c) => {
              const people = members.filter((m) => m.company_id === c.id);
              const owners = people.filter((m) => m.ops_role === "owner");
              return (
                <div key={c.id} className="item" style={{ alignItems: "flex-start", gap: 12 }}>
                  <div className="ic">{c.ops_demo ? <FlaskConical size={18} /> : <Blocks size={18} />}</div>
                  <div className="grow col tight" style={{ minWidth: 0 }}>
                    <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
                      <b className="ellipsis">{c.name}</b>
                      {c.ops_demo ? <span className="pill grey">Demo</span> : null}
                      {betaIds.has(c.id) ? <span className="pill">Beta</span> : null}
                      {betaIds.has(c.id) ? (() => {
                        const n = postsThisMonth(((c as Co & { ops_settings?: { beta_posts?: BetaPost[] } }).ops_settings?.beta_posts ?? [])).length;
                        return <span className={`pill ${n >= CHALLENGE.posts ? "ok" : "grey"}`} title="SFWW posts logged in December">{n}/{CHALLENGE.posts} Dec posts{n >= CHALLENGE.posts ? ": $0.03/lb off in January" : ""}</span>;
                      })() : null}
                      {!c.ops_enabled ? <span className="pill warn">Off</span> : null}
                      {!c.ops_demo && supportOpen(c) ? <span className="pill ok">AMBIT can help until {dateShort(c.ops_support_until)}</span> : null}
                    </div>
                    <span className="tiny faint">
                      {owners.length ? `Owner: ${owners.map((o) => o.full_name || o.email).join(", ")}` : c.ops_demo ? "AMBIT demo" : "No owner has signed in yet"}
                      {` · ${people.length} on the team · on since ${dateShort(c.ops_enabled_at)}`}
                    </span>
                  </div>
                  <div className="row wrap" style={{ gap: 8 }}>
                    {c.ops_enabled && !c.ops_demo ? (
                      <Link href={`/admin/ops?b=${c.id}#beta`} className="btn sm dark"><Send size={15} /> Beta invite</Link>
                    ) : null}
                    {c.ops_enabled ? (
                      <form action={viewAsContractor}>
                        <input type="hidden" name="company_id" value={c.id} />
                        <Submit className="btn sm" pendingText={supportOpen(c) ? "Opening…" : "Asking…"}>
                          <ScreenShare size={15} /> View as contractor
                        </Submit>
                      </form>
                    ) : null}
                    {c.ops_demo && c.ops_enabled ? (
                      <form action={fillDemo}>
                        <input type="hidden" name="company_id" value={c.id} />
                        <ConfirmSubmit className="btn sm dark" pendingText="Loading…" confirm={`Load about 300 sample jobs into "${c.name}"? Anything already in this demo is replaced.`}>Fill with sample jobs</ConfirmSubmit>
                      </form>
                    ) : null}
                    {c.ops_demo ? (
                      <form action={deleteDemo}>
                        <input type="hidden" name="company_id" value={c.id} />
                        <ConfirmSubmit className="btn sm ghost" pendingText="…" confirm={`Delete the "${c.name}" demo and everything in it? This can't be undone.`}>Delete demo</ConfirmSubmit>
                      </form>
                    ) : null}
                    {c.ops_enabled ? (
                      <form action={turnOff}>
                        <input type="hidden" name="company_id" value={c.id} />
                        <Submit className="btn sm ghost" pendingText="…">Turn off</Submit>
                      </form>
                    ) : (
                      <form action={turnBackOn}>
                        <input type="hidden" name="company_id" value={c.id} />
                        <input type="hidden" name="demo" value={c.ops_demo ? "1" : ""} />
                        <Submit className="btn sm dark" pendingText="…">Turn back on</Submit>
                      </form>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {betaPick.data ? (
        <section className="section card col" style={{ gap: 12 }} id="beta">
          <div className="row between" style={{ gap: 8 }}>
            <div className="col tight">
              <b>Send an AMBIT-OPS beta invite · {betaPick.data.name}</b>
              <span className="tiny faint">A private link by text and email: the welcome video, the NDA to sign with their finger, then their login. Everyone else they add later gets their own invite and signs too.</span>
            </div>
            <Link href="/admin/ops" className="linkbtn tiny">Close</Link>
          </div>
          <TurnOnForm companyId={betaPick.data.id} logins={(betaLogins ?? []) as { id: string; full_name: string | null; email: string; phone: string | null }[]} mode="beta" contact={{ name: betaPick.data.contact_name, email: betaPick.data.email, phone: betaPick.data.phone }} />
        </section>
      ) : null}

      <section className="section card col" style={{ gap: 10 }}>
        <div className="col tight">
          <b><FileSignature size={16} style={{ verticalAlign: -3 }} /> Signed beta NDAs ({ndas.length})</b>
          <span className="tiny faint">Every person signs before they get a login. A signed copy is emailed to them and to you.</span>
        </div>
        {ndas.length ? (
          <div className="list">
            {ndas.map((n) => (
              <Link key={n.id} href={`/admin/ops/nda/${n.id}`} className="item">
                <div className="ic"><FileSignature size={18} /></div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="t ellipsis">{n.full_name}{n.title ? `, ${n.title}` : ""} · {n.company_name ?? "—"}</div>
                  <div className="s ellipsis">{n.email} · signed {dateShort(n.signed_at)}</div>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <span className="small muted">None yet.</span>
        )}
      </section>

      <section className="section card col" style={{ gap: 12 }}>
        <div className="col tight">
          <b>Turn on AMBIT-OPS for a customer</b>
          <span className="tiny faint">Their product library starts with AMBIT foam sets and fiberglass, priced from their own AMBIT invoices.</span>
        </div>
        {picked.data ? (
          <>
            <div className="row between" style={{ gap: 8 }}>
              <span><b>{picked.data.name}</b> <span className="tiny faint">{[picked.data.account_no, [picked.data.city, picked.data.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</span></span>
              <Link href="/admin/ops" className="linkbtn tiny">Pick another</Link>
            </div>
            <TurnOnForm companyId={picked.data.id} logins={(logins ?? []) as { id: string; full_name: string | null; email: string; phone: string | null }[]} contact={{ name: picked.data.contact_name, email: picked.data.email, phone: picked.data.phone }} />
          </>
        ) : (
          <>
            <CustomerSearch initial={q} />
          </>
        )}
      </section>

      <section className="section card col" style={{ gap: 10 }}>
        <div className="col tight">
          <b>Demo workspace</b>
          <span className="tiny faint">A pretend contractor for trying OPS and showing it to customers. It isn&apos;t a real customer and never shows in ordering.</span>
        </div>
        <form action={createDemo} className="row wrap" style={{ gap: 8 }}>
          <input className="input sm" name="name" placeholder="AMBIT Demo Insulation" maxLength={80} style={{ flex: "1 1 220px" }} />
          <Submit className="btn sm" pendingText="Creating…"><FlaskConical size={15} /> Create and open</Submit>
        </form>
        {profile.ops_workspace ? <span className="tiny faint">You&apos;re in a workspace now; creating a demo switches you to it.</span> : null}
      </section>
    </main>
  );
}
