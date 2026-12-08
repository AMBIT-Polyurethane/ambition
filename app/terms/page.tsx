import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of Use" };

/** Public. The end-user license agreement (EULA) for Intuit's app listing, and the app's terms of use. */
export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use (End-User License Agreement)" updated="December 8, 2026">
      <p>
        These terms are an agreement between you and AMBIT Polyurethane LLC (&ldquo;AMBIT&rdquo;) for using AMBIT Intelligence (&ldquo;A.I.&rdquo;, including AMBIT-OPS,
        the &ldquo;app&rdquo;). By signing in or using the app, you agree to them. If you use the app for a company, you agree for that company too.
      </p>

      <h2>1. Who can use the app</h2>
      <p>
        The app is for AMBIT staff, AMBIT&apos;s customers and the people they authorize. AMBIT or your company&apos;s account owner decides who gets access and what
        each person can see and do. You must be 18 or older.
      </p>

      <h2>2. Your license</h2>
      <p>
        AMBIT gives you a limited, non-exclusive, non-transferable right to use the app for your own business while your access is active. You may not copy,
        resell, reverse-engineer or try to get around the app&apos;s security, or use it to break the law or harm anyone.
      </p>

      <h2>3. Your account</h2>
      <p>
        Keep your sign-in private and tell us right away at <a href="mailto:orders@ambitpu.com">orders@ambitpu.com</a> if you think someone else is using it. You&apos;re
        responsible for what happens under your account.
      </p>

      <h2>4. Your data</h2>
      <p>
        Your company owns the information it puts in the app. You give AMBIT permission to store, process and display it only as needed to run the app for you,
        provide support and keep the app secure. Our <a href="/privacy">Privacy Policy</a> explains how we handle it.
      </p>

      <h2>5. QuickBooks Online and other connected services</h2>
      <p>
        If your company connects QuickBooks Online or another service, you authorize A.I. to read and, only where your company switches it on, write records in
        that service as described in the app&apos;s settings. Intuit and other providers are not part of this agreement; their own terms apply to their services.
        Review records synced into your accounting system; you remain responsible for your books, taxes and accounting decisions. You can disconnect at any time.
      </p>

      <h2>6. Prices, quotes and calculations</h2>
      <p>
        Quotes, coverage estimates, material calculations and similar tools in the app are aids, not guarantees. Check them before relying on them. Product
        prices, availability and order totals are confirmed by AMBIT or the seller before an order is final.
      </p>

      <h2>7. Changes and availability</h2>
      <p>
        We improve the app often and may change or remove features. We work to keep it available but can&apos;t promise it will always be uninterrupted or error-free.
        We may update these terms; the date at the top shows the latest version, and continuing to use the app means you accept the update.
      </p>

      <h2>8. Ending access</h2>
      <p>
        You can stop using the app at any time. AMBIT or your company&apos;s account owner may suspend or end access, for example if these terms are broken or the
        business relationship ends.
      </p>

      <h2>9. Disclaimer</h2>
      <p>
        The app is provided &ldquo;as is&rdquo; and &ldquo;as available.&rdquo; To the extent the law allows, AMBIT disclaims all warranties, including fitness for a particular
        purpose and non-infringement.
      </p>

      <h2>10. Limit of liability</h2>
      <p>
        To the extent the law allows, AMBIT is not liable for indirect, incidental, special or consequential damages, or lost profits or data, arising from use of
        the app. AMBIT&apos;s total liability for any claim about the app is limited to the amount you paid AMBIT for the app in the 12 months before the claim, or
        $100 if you paid nothing.
      </p>

      <h2>11. Contact</h2>
      <p>
        AMBIT Polyurethane LLC · <a href="mailto:orders@ambitpu.com">orders@ambitpu.com</a> · 817-677-1200
      </p>
    </LegalPage>
  );
}
