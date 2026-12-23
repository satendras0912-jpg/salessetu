import Link from "next/link";
import LegalLayout from "../components/LegalLayout";
export const metadata = {
  title: "Privacy Policy | SalesSetu",
  description:
    "How SalesSetu handles account data, property enquiries, WhatsApp messages and deletion requests.",
};
export default function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy">
      <p>
        SalesSetu is a real estate CRM from Digital Avalokan AI. Digital
        Avalokan Company, India, is responsible for the Meta Platform data
        SalesSetu receives. This notice covers people who request a demo, teams
        using the CRM and people who contact those teams. If you enquired about
        a property, the business you contacted manages your enquiry. You can
        contact it directly or ask us to help identify the relevant workspace.
      </p>
      <section>
        <h2>What we receive and why</h2>
        <ul>
          <li>
            We use names, email addresses, sign-in details, roles and workspace
            memberships to authenticate users, control access and provide
            support.
          </li>
          <li>
            For demo and property enquiries, we receive contact details,
            property interests, location preferences, budget, source and
            campaign information. We use them to arrange callbacks, assign
            advisers, track follow-ups and manage appointments.
          </li>
          <li>
            We keep consent choices, opt-outs and service logs to honour
            communication preferences, investigate errors and help prevent
            misuse. Session cookies keep users signed in.
          </li>
        </ul>
      </section>
      <section>
        <h2>WhatsApp and Meta data</h2>
        <p>
          When a workspace owner connects WhatsApp, Meta provides account and
          sender identifiers, a display phone number and authorization
          information. We use these to match the sender to its workspace,
          register a new number where authorized, subscribe to events and
          retrieve template names, languages, content and approval states.
          Business access tokens stored through Embedded Signup are encrypted.
          SalesSetu does not save the two-step registration PIN.
        </p>
        <p>
          We use recipient numbers, template selections, replies, message
          identifiers, timestamps and delivery or read events to send permitted
          messages, show a conversation in the correct workspace and respect
          opt-outs. A first enquiry can arrive without a matching CRM record. A
          reply alone does not authorize marketing. We do not use Meta message
          data to build advertising audiences or sell it.
        </p>
        <p>
          Facebook Login for Business is used to authorize the business
          connection. SalesSetu uses its own workspace login. The connection
          does not require importing a Facebook friends list, profile photo or
          personal posts.
        </p>
      </section>
      <section>
        <h2>Calls and communication choices</h2>
        <p>
          Where enabled with permission, an AI calling provider such as Bolna
          may process a phone number, call details and qualification answers.
          SalesSetu can use those answers to help the business plan follow-up.
          Permission to call does not by itself authorize WhatsApp outreach.
          Tell the caller to stop, reply STOP to the connected WhatsApp number
          or contact the business to withdraw permission.
        </p>
      </section>
      <section>
        <h2>Who can access information</h2>
        <p>
          Authorized workspace users have access according to their roles. Owner
          controls restrict WhatsApp setup and inbox access. Providers
          supporting the service include Vercel for hosting, Supabase for
          authentication and storage, and Meta for WhatsApp. Providers may
          process data outside your country. Information may also be disclosed
          where required by applicable law.
        </p>
      </section>
      <section>
        <h2>Retention and removal</h2>
        <p>
          We retain information while needed for the workspace service, support,
          security and applicable record-keeping obligations. Retention depends
          on the record and the workspace. A limited suppression record may be
          needed to keep a withdrawn permission in force. Removing an
          integration does not automatically erase earlier conversations. Copies
          in backups may remain until their normal rotation.
        </p>
      </section>
      <section>
        <h2>Your choices and concerns</h2>
        <p>
          For access, correction, withdrawal, deletion or a privacy complaint,
          email <a href="mailto:support@salessetu.in">support@salessetu.in</a>.
          Include the relevant business and enough detail to locate your
          request. We may verify your identity or coordinate with the business.
          See <Link href="/data-deletion">how to request data deletion</Link>.
        </p>
      </section>
    </LegalLayout>
  );
}
