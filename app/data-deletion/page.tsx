import LegalLayout from "../components/LegalLayout";
export const metadata = {
  title: "Data Deletion Instructions | SalesSetu",
  description:
    "Request deletion of SalesSetu account, Facebook connection, WhatsApp conversation or property enquiry data without logging in.",
};
export default function Deletion() {
  return (
    <LegalLayout title="Data deletion instructions">
      <p>
        You can request deletion of data held by SalesSetu without signing in.
        These steps also apply if you connected through Facebook Login for
        Business or only exchanged WhatsApp messages with a business using
        SalesSetu.
      </p>
      <section className="rounded-2xl border border-cyan-300/25 bg-cyan-300/5 p-5">
        <h2>Send a deletion request</h2>
        <ol>
          <li>
            Email{" "}
            <a href="mailto:support@salessetu.in?subject=SalesSetu%20Data%20Deletion%20Request">
              support@salessetu.in
            </a>{" "}
            with the subject <strong>SalesSetu Data Deletion Request</strong>.
          </li>
          <li>
            Include the name of the business you contacted and your account
            email or the WhatsApp number used, including its country code. Give
            an approximate date if it helps identify the conversation.
          </li>
          <li>
            Say what you want deleted. Examples include a demo request, property
            enquiry, message history, Facebook business connection data or your
            SalesSetu account. Owners can also request that we disconnect an
            integration and remove its stored authorization.
          </li>
        </ol>
        <p>
          Never send a password, OTP, registration PIN, API token or identity
          document with this email.
        </p>
      </section>
      <section>
        <h2>What happens next</h2>
        <p>
          We check that the request comes from the person concerned or an
          authorized representative. For a business workspace, we may need to
          coordinate with its owner. We will reply by email with the result, any
          further verification needed or an explanation of any information we
          must retain. Reply in the same email thread for a status update or to
          raise a concern.
        </p>
        <p>
          Limited information may need to remain for security, opt-out
          enforcement, disputes or legal obligations. Backup copies may remain
          until they rotate. Another business, Meta or a message recipient may
          keep separate copies outside SalesSetu. Contact them directly about
          those copies.
        </p>
      </section>
      <section>
        <h2>Stopping messages and disconnecting Meta</h2>
        <p>
          Reply STOP to the connected WhatsApp number to opt out. This stops
          further outreach through that connection without deleting your
          records. A business administrator can also remove SalesSetu from the
          business integrations connected to their Facebook account. Email us
          separately for deletion of stored records.
        </p>
      </section>
    </LegalLayout>
  );
}
