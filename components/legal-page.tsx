import Link from "next/link";
import type { ReactNode } from "react";

/** The shell for AMBIT Intelligence's public pages (privacy policy, terms, QuickBooks disconnected). No sign-in needed. */
export function LegalPage({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <main className="legal">
      <header className="legal-top">
        <Link href="/" className="legal-brand">AMBIT Intelligence</Link>
        <nav className="legal-nav">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </header>
      <article className="legal-card">
        <h1>{title}</h1>
        {updated ? <p className="legal-date">Last updated {updated}</p> : null}
        {children}
      </article>
      <footer className="legal-foot">
        AMBIT Polyurethane LLC · <a href="mailto:orders@ambitpu.com">orders@ambitpu.com</a> · 817-677-1200
      </footer>
    </main>
  );
}
