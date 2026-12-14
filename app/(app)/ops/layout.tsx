import { LifeBuoy } from "lucide-react";
import { getWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { OpsNav } from "@/components/ops/ops-nav";
import { Submit } from "@/components/forms";
import { leaveWorkspace } from "./workspace-actions";
import { brandCss, pickBrand, type BrandTheme } from "@/lib/ops/brand";
import { GuideCoach } from "@/components/ops/ai/guide";
import { createClient } from "@/lib/supabase/server";
import { NdaSign } from "@/components/ops/nda-sign";
import { NDA_TITLE, NDA_VERSION, ndaSections } from "@/lib/ops/nda";
import { opsSignNda } from "@/app/beta/actions";
import { Presence } from "@/components/ops/presence";
import { TableCards } from "@/components/ops/table-cards";
import { OpsLive } from "@/components/ops/live";

// Every AMBIT-OPS screen: the contractor's colors, the workflow strip across the top, and a banner when an
// AMBIT admin is helping in a contractor's workspace (so it's never mistaken for AMBIT's own data).
export default async function OpsLayout({ children }: { children: React.ReactNode }) {
  const s = await getWorkspace();
  if (!s) return <>{children}</>;
  const { ws, profile } = s;
  // The contractor's colors (from their logo) for everything inside the workspace. AMBIT keeps the frame.
  const brand = pickBrand(((ws.company.ops_settings ?? {}) as { theme?: BrandTheme }).theme, ws.settings.color);
  // Private beta (0131): everyone on the team signs the NDA before they can use AMBIT-OPS (AMBIT support excepted).
  // Beta contractors get onboarded by AMBIT in person, so the automatic setup guide stays out of the way.
  let beta = false;
  // (ops_beta comes with the workspace: no extra trip to the database on every screen.)
  if (!ws.support && ws.company.ops_beta) {
    beta = true;
    const supabase = await createClient();
    const { data: signed } = await supabase.rpc("ops_nda_signed", { p_company: ws.company.id });
    if (!signed) {
      return (
        <main className="shell">
          <div className="beta-top" style={{ marginBottom: 14 }}>
            <span className="beta-atom" aria-hidden="true"><img src="/brand/atom-mark.png" alt="" /></span>
            <span className="beta-mark">AMBIT<span>-OPS</span></span>
            <span className="beta-tag">BETA</span>
          </div>
          <p className="muted small" style={{ marginTop: 0 }}>
            AMBIT-OPS is in a private beta. Before you can use it, read and sign the confidentiality agreement for {ws.brand}.
          </p>
          <NdaSign title={NDA_TITLE} version={NDA_VERSION} company={ws.brand} sections={ndaSections(ws.brand)} defaultName={profile.full_name ?? ""} action={opsSignNda} />
        </main>
      );
    }
  }
  return (
    <div className={`ops-brand${brand.fromLogo ? " has-brand" : ""}`}>
      <style dangerouslySetInnerHTML={{ __html: brandCss(brand) }} />
      {ws.support ? (
        <div className="ops-support">
          <LifeBuoy size={16} />
          <span className="grow">
            {ws.company.ops_demo ? "AMBIT demo workspace: " : "Helping as AMBIT support in "}
            <b>{ws.brand}</b>
            {ws.company.ops_demo ? "" : " (visits are logged for the owner)"}
          </span>
          <form action={leaveWorkspace}>
            <Submit className="btn sm ghost" pendingText="…">Leave</Submit>
          </form>
        </div>
      ) : null}
      {!opsCan.fieldOnly(ws.role) ? <OpsNav crm={opsCan.crm(ws.role)} manage={opsCan.manage(ws.role)} costing={opsCan.costing(ws.role)} board={(beta && opsCan.manage(ws.role)) || ws.support} proServ={opsCan.proServ(ws.role)} /> : null}
      {children}
      {beta || ws.support ? <Presence /> : null}
      {/* 0157: who else is in here, live updates, and AMBIT's "View as contractor" pop-up / visit bar. */}
      <OpsLive support={ws.support} brand={ws.brand} canAnswer={!ws.support && (ws.role === "owner" || ws.role === "office")} />
      <TableCards />
      {opsCan.manage(ws.role) && !beta ? <GuideCoach userId={profile.id} /> : null}
    </div>
  );
}
