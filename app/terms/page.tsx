import Link from "next/link";
import LegalLayout from "../components/LegalLayout";
export const metadata = {
  title: "Terms & Conditions | SalesSetu",
  description:
    "Terms for SalesSetu workspaces, authorized users and optional messaging and calling features.",
};
export default function Terms() {
  return (
    <LegalLayout title="Terms & Conditions">
      <p>
        These terms govern the use of SalesSetu, a real estate CRM from Digital
        Avalokan AI, operated by Digital Avalokan Company, India. Use the
        service only if you have authority to act for the workspace you
        represent.
      </p>
      <section>
        <h2>Workspaces and access</h2>
        <p>
          Workspace owners manage who can access their business records. Keep
          credentials private, review team permissions and remove access when a
          team member leaves. Notify support promptly about suspected misuse. Do
          not access another workspace without authorization.
        </p>
      </section>
      <section>
        <h2>Property and customer information</h2>
        <p>
          Provide accurate information and use only data you have permission to
          process. You are responsible for your property claims, pricing,
          project approvals and communications. Check important details before
          relying on generated answers, lead scores or suggested follow-ups.
          SalesSetu does not guarantee leads, bookings, revenue or investment
          returns.
        </p>
      </section>
      <section>
        <h2>WhatsApp, calling and automation</h2>
        <p>
          Only connect accounts and numbers you control. Obtain and document
          permission for each channel before outreach. Respect opt-outs,
          provider policies, applicable time restrictions and the rules for
          approved WhatsApp templates. Do not use scraped contact lists,
          unsolicited bulk messaging or misleading caller identities. Sandbox
          access is for authorized tests only.
        </p>
        <p>
          Optional integrations depend on provider eligibility, permissions and
          availability. An integration may stop when approval or authorization
          expires. A provider may bill you separately. Connecting a number does
          not automatically enable sending.
        </p>
      </section>
      <section>
        <h2>Service and billing</h2>
        <p>
          Plan features, fees, renewal and cancellation terms depend on the
          order or agreement you accept. Check those terms before purchasing. We
          may restrict access to address misuse, a security risk or a provider
          requirement. For assistance with your account, cancellation or
          records, contact support.
        </p>
      </section>
      <section>
        <h2>Privacy and support</h2>
        <p>
          See the <Link href="/privacy-policy">Privacy Policy</Link> and{" "}
          <Link href="/data-deletion">data deletion instructions</Link>. For
          questions or complaints, email{" "}
          <a href="mailto:support@salessetu.in">support@salessetu.in</a>.
        </p>
      </section>
    </LegalLayout>
  );
}
