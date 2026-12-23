import LegalLayout from "../components/LegalLayout"

export default function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy">

      <section>
        <h2 className="text-2xl font-semibold mb-3 text-cyan-400">
          Information We Collect
        </h2>
        <p className="text-gray-300 leading-relaxed">
          We collect your name, phone number, project details, and location 
          and campaign attribution information submitted with demo enquiries.
        </p>
      </section>

      <section>
        <h2 className="text-2xl font-semibold mb-3 text-cyan-400">
          How We Use Your Data
        </h2>
        <p className="text-gray-300 leading-relaxed">
          We use demo enquiries to arrange a callback. AI calls and WhatsApp follow-ups require separate permission.
        </p>
      </section>

      <section>
        <h2 className="text-2xl font-semibold mb-3 text-cyan-400">
          Data Security
        </h2>
        <p className="text-gray-300 leading-relaxed">
          When enabled, Bolna processes calling information and Meta processes WhatsApp messages.
          SalesSetu can store call answers, contact permissions, message replies and delivery updates for follow-up.
          You can ask the caller to stop or reply STOP on WhatsApp.
        </p>
      </section>

      <section>
        <h2 className="text-2xl font-semibold mb-3 text-cyan-400">
          Contact
        </h2>
        <p className="text-gray-300">
          To request access, correction, withdrawal or deletion, email <a href="mailto:support@salessetu.in" className="underline">support@salessetu.in</a>.
        </p>
      </section>

    </LegalLayout>
  )
}