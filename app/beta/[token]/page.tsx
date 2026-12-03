import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { betaLookup } from "@/lib/ops/beta";
import { NDA_TITLE, NDA_VERSION, ndaSections } from "@/lib/ops/nda";
import { PW_RULE_EN } from "@/lib/password";
import { BetaFlow } from "@/components/ops/beta-flow";

export const metadata = { title: "AMBIT-OPS private beta", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** The private beta invite link from the text and email (0131). */
export default async function BetaInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const info = await betaLookup(supabase, token);

  if (!info || info.state !== "open" || !info.beta) {
    return (
      <main className="beta-page beta-gone">
        <div className="beta-top">
          <span className="beta-atom" aria-hidden="true"><img src="/brand/atom-mark.png" alt="" /></span>
          <span className="beta-mark">AMBIT<span>-OPS</span></span>
          <span className="beta-tag">BETA</span>
        </div>
        <div className="alert warn">
          {info?.state === "used"
            ? "This invite was already used, so your login is set up. Sign in with your email and password."
            : "This invite link has expired or was replaced by a newer one. Ask AMBIT to send you a new invite."}
        </div>
        <Link href="/signin?next=/ops" className="btn block">Go to sign in</Link>
      </main>
    );
  }

  const company = info.company_name ?? "the Company";
  return (
    <main className="beta-root">
      <BetaFlow
        token={token}
        company={company}
        email={info.email}
        name={info.full_name ?? ""}
        phone={info.phone ?? ""}
        invitedBy={info.invited_by_name ?? "AMBIT"}
        hasAccount={info.has_account}
        signed={info.nda_signed}
        team={info.ops_role !== "owner"}
        nda={{ title: NDA_TITLE, version: NDA_VERSION, sections: ndaSections(company) }}
        rule={PW_RULE_EN}
      />
    </main>
  );
}
