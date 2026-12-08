import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "QuickBooks disconnected" };

/** Public. Intuit's "Disconnect URL": where QuickBooks sends someone after they disconnect AMBIT Intelligence from the QuickBooks side. */
export default function QboDisconnected() {
  return (
    <LegalPage title="QuickBooks is disconnected">
      <p>
        AMBIT Intelligence no longer has access to your QuickBooks company. Disconnecting didn&apos;t change anything in QuickBooks, and the records already in AMBIT
        Intelligence are still there.
      </p>
      <h2>To connect again</h2>
      <ul>
        <li><b>AMBIT staff:</b> sign in, then go to Admin &rsaquo; QuickBooks and click Connect.</li>
        <li><b>Contractors (AMBIT-OPS):</b> sign in, then go to Settings &rsaquo; Invoices &amp; QuickBooks and click Connect.</li>
      </ul>
      <p style={{ marginTop: 18 }}>
        <Link href="/" className="btn">Sign in to AMBIT Intelligence</Link>
      </p>
      <p className="legal-date" style={{ marginTop: 14 }}>
        Questions? <a href="mailto:orders@ambitpu.com">orders@ambitpu.com</a>
      </p>
    </LegalPage>
  );
}
