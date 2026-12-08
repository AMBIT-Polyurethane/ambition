import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy Policy" };

/** Public. Linked from Intuit's app listing (production keys) and anywhere else a privacy policy is asked for. */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="December 8, 2026">
      <p>
        AMBIT Intelligence (&ldquo;A.I.&rdquo;, including AMBIT-OPS) is a web app run by AMBIT Polyurethane LLC (&ldquo;AMBIT&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) for
        AMBIT staff, AMBIT&apos;s contractor customers and the people who work for them. This policy explains what information the app collects, how we use it, and
        the choices you have. AMBIT&apos;s company-wide policy is at <a href="https://ambitpu.com/privacy/" target="_blank" rel="noopener">ambitpu.com/privacy</a>; where
        the two differ for this app, this page applies.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li><b>Account information:</b> your name, email, phone number, company, location and role.</li>
        <li>
          <b>Business records you or your team enter:</b> orders, quotes, customers, jobs, schedules, invoices, payments, inventory, receiving reports, expenses,
          time off and travel requests, and the photos and documents you upload.
        </li>
        <li><b>Technical information:</b> sign-in times, browser and device type, and IP address, used to keep accounts secure and the app working.</li>
        <li><b>Information from services you connect,</b> such as QuickBooks Online (see below) or a bank or card feed for expenses.</li>
      </ul>

      <h2>QuickBooks Online data</h2>
      <p>
        A company can connect its QuickBooks Online account to A.I. Only someone with permission in that QuickBooks company can connect it, on Intuit&apos;s own
        sign-in page. We never see or store QuickBooks passwords.
      </p>
      <ul>
        <li>
          <b>What we access:</b> only what the features that company turns on need: company name, customers, products and services, invoices, payments, vendors
          and purchase orders.
        </li>
        <li>
          <b>How we use it:</b> only to keep records matched between A.I. and that company&apos;s QuickBooks, and to show that company reports, such as where the
          two disagree. Each sync direction is switched on separately, and nothing is sent to QuickBooks unless the company has switched it on.
        </li>
        <li>
          <b>What we never do:</b> sell QuickBooks data, use it for advertising, use it to train AI models, or show one company&apos;s QuickBooks data to another
          company.
        </li>
        <li><b>Security:</b> the access tokens Intuit gives us are stored encrypted, and all traffic uses HTTPS.</li>
        <li>
          <b>Disconnecting:</b> a company can disconnect at any time from its QuickBooks settings in A.I. or from the Apps area of QuickBooks. Disconnecting stops
          all access right away. Records already copied into A.I. stay part of that company&apos;s account unless it asks us to delete them.
        </li>
      </ul>

      <h2>How we use information</h2>
      <ul>
        <li>To run the app: process orders and quotes, schedule work, track inventory, send invoices and keep accounts up to date.</li>
        <li>To contact you about your orders, jobs and account by email, in-app notices and (only if you agreed) text messages.</li>
        <li>To keep the app secure, prevent misuse, provide support and fix problems.</li>
        <li>To improve the app&apos;s features.</li>
      </ul>

      <h2>Who we share it with</h2>
      <p>We don&apos;t sell personal information. We share it only:</p>
      <ul>
        <li>
          With service providers that run parts of the app for us, such as hosting and database, email delivery, text messaging, bank and card feeds, and AI
          features that read documents or answer questions you ask. They may use the information only to provide their service to us.
        </li>
        <li>Within your own company&apos;s account, with the people your company has given access to.</li>
        <li>With the services you choose to connect, such as QuickBooks Online, as described above.</li>
        <li>When the law requires it, or to protect the rights and safety of AMBIT, our users or others.</li>
        <li>If AMBIT is involved in a merger or sale, as part of that transaction and under this policy.</li>
      </ul>

      <h2>Text messages</h2>
      <p>
        We text only people who opt in, and only about their orders and account. Reply STOP to stop or HELP for help. Message and data rates may apply. We never
        share mobile numbers or text-message consent with anyone for their marketing.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep information while the account is active and as long as needed for business, tax and legal records. When a company leaves A.I., we delete or
        anonymize its information on request unless we are required to keep it.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>You can view and update your profile in the app, and delete your login from your Profile page.</li>
        <li>To ask for a copy of your information, a correction or deletion, email <a href="mailto:orders@ambitpu.com">orders@ambitpu.com</a>.</li>
        <li>Your company&apos;s owner or admin can disconnect QuickBooks or other connected services at any time.</li>
      </ul>

      <h2>Children</h2>
      <p>A.I. is a business tool for adults and is not meant for anyone under 18.</p>

      <h2>Changes to this policy</h2>
      <p>If we change this policy, we&apos;ll update the date at the top, and for important changes we&apos;ll let account owners know in the app or by email.</p>

      <h2>Contact us</h2>
      <p>
        AMBIT Polyurethane LLC · <a href="mailto:orders@ambitpu.com">orders@ambitpu.com</a> · 817-677-1200
      </p>
    </LegalPage>
  );
}
