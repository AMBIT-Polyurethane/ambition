import type { Metadata } from "next";
import { Submit } from "@/components/forms";
import { safeNext } from "@/lib/origin";
import { confirmLink } from "./actions";

// The link is the key: keep it out of search engines and out of Referer headers.
export const metadata: Metadata = { title: "Continue", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const WHAT: Record<string, { title: string; es: string; button: string }> = {
  recovery: { title: "Choose a new password", es: "Elija una contraseña nueva", button: "Choose a new password" },
  signup: { title: "Confirm your email", es: "Confirme su correo", button: "Confirm my email" },
  email: { title: "Confirm your email", es: "Confirme su correo", button: "Confirm my email" },
  email_change: { title: "Confirm your new email", es: "Confirme su correo nuevo", button: "Confirm my email" },
  magiclink: { title: "Sign in", es: "Iniciar sesión", button: "Sign in" },
  invite: { title: "Accept your invite", es: "Acepte su invitación", button: "Continue" },
};

/**
 * Emailed links (reset password, confirm email, sign-in links) land here first. The one-time link is only used when
 * the person taps the button: email security scanners (Microsoft Safe Links) open every link in an email to check it,
 * and before this page their check used up the link before the person could.
 */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const tokenHash = String(sp.token_hash ?? "");
  const type = String(sp.type ?? "");
  const next = safeNext(sp.next);
  const w = WHAT[type] ?? WHAT.magiclink;
  const ok = /^[A-Za-z0-9_-]{10,200}$/.test(tokenHash) && type in WHAT;

  return (
    <div className="theme-light approve-page">
      <main className="shell no-tabs" style={{ maxWidth: 480, paddingTop: 40 }}>
        <img src="/brand/logo-dark.png" alt="AMBIT Polyurethane" style={{ height: 34, width: "auto", alignSelf: "flex-start" }} />
        {ok ? (
          <form action={confirmLink} className="card col" style={{ gap: 14 }}>
            <div className="col tight">
              <b style={{ fontSize: 20 }}>{w.title}</b>
              <span className="small muted">{w.es}</span>
            </div>
            <span className="small muted">Tap the button to keep going. · Toque el botón para continuar.</span>
            <input type="hidden" name="token_hash" value={tokenHash} />
            <input type="hidden" name="type" value={type} />
            <input type="hidden" name="next" value={next} />
            <Submit className="btn block" pendingText="One moment…">{w.button}</Submit>
          </form>
        ) : (
          <div className="alert err">This link isn&apos;t complete. Ask for a new email and use the newest one.</div>
        )}
      </main>
    </div>
  );
}
