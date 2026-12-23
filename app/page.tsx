import BuyerWalkthrough from "../components/BuyerWalkthrough";
import DemoForm from "../components/DemoForm";
import RecoveryLandingGuard from "@/components/auth/RecoveryLandingGuard";
import Footer from "./components/Footer";
import Navbar from "./components/Navbar";

export default function Home() {
  return (
    <>
    <RecoveryLandingGuard />
    <Navbar />
    <main className="bg-[#0A0A0A] text-white">

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-28 lg:grid-cols-2 lg:pt-40">
        <div>
          <p className="text-sm font-semibold uppercase tracking-widest text-cyan-300">Real estate CRM · India</p>
          <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl lg:text-6xl">
            Every property enquiry needs <span className="text-cyan-300">a clear next step.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-8 text-slate-300">
            Give each buyer an advisor, track their budget and preferences, and follow the enquiry through site visits and booking.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#demo" className="rounded-xl bg-cyan-300 px-5 py-3 font-semibold text-black hover:bg-cyan-200">Request a free demo</a>
            <a href="#how-it-works" className="rounded-xl border border-slate-600 px-5 py-3 hover:border-cyan-300">See the workflow</a>
          </div>
          <p className="mt-6 text-sm leading-6 text-slate-400">AI calls and WhatsApp follow-ups require provider setup, approval and buyer permission.</p>
        </div>
        <BuyerWalkthrough />
      </section>
      <section id="how-it-works" className="scroll-mt-16 bg-slate-900/60 px-5 py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-3xl font-semibold">From the first enquiry to the site visit</h2>
          <div className="mt-9 grid gap-8 md:grid-cols-3">
            {[
              ["Capture", "See which campaign brought the buyer in. Review duplicates and leads still waiting for an advisor."],
              ["Qualify", "Record location, budget and timeline. With an approved calling setup, use a consented Hindi or Hinglish AI call."],
              ["Follow up", "See overdue tasks, share approved WhatsApp messages after opt-in and coordinate site visits in India time."],
            ].map(([title, body], i) => <div key={title} className="border-t border-slate-700 pt-5">
              <h3 className="text-xl font-semibold"><span className="mr-3 text-cyan-300">0{i + 1}</span>{title}</h3>
              <p className="mt-3 leading-7 text-slate-300">{body}</p>
            </div>)}
          </div>
          <div className="mt-8 flex flex-wrap gap-5 text-sm text-cyan-300 underline underline-offset-4">
            <a href="/real-estate-sales-acceleration">Sales workflows for brokers</a>
            <a href="/real-estate-lead-automation">Lead automation for developers</a>
          </div>
        </div>
      </section>
{/* PRICING SECTION */}
<section id="plans" className="py-28 px-6 bg-[#111111]">
  <div className="max-w-6xl mx-auto text-center">

    <h2 className="text-3xl md:text-4xl font-bold mb-6">
      Plans for real estate teams
    </h2>

    <p className="text-gray-400 max-w-2xl mx-auto mb-16">
      Ask us to confirm channel availability, provider charges and usage limits for your team before you subscribe.
    </p>

    <div className="grid md:grid-cols-3 gap-8">

      {/* BASIC */}
      <div className="bg-[#1A1A1A] border border-gray-800 p-8 rounded-2xl">
        <h3 className="text-xl font-semibold mb-4">Starter</h3>
        <p className="text-4xl font-bold text-white mb-6">
          ₹9,999<span className="text-sm text-gray-400">/month</span>
        </p>

        <ul className="space-y-3 text-gray-400 text-sm mb-8">
          <li>✔ Up to 500 leads/month</li>
          <li>✔ AI calling pilot</li>
          <li>✔ WhatsApp follow-up pilot</li>
          <li>✔ Basic Lead Dashboard</li>
        </ul>

        <a
  href="#demo"
  className="border border-gray-700 px-6 py-3 rounded-xl inline-block text-center hover:bg-gray-800 transition"
>
  Request demo
</a>
      </div>

      {/* PRO – HIGHLIGHTED */}
      <div className="bg-[#0A0A0A] border-2 border-cyan-500 p-8 rounded-2xl relative">

        <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-cyan-500 text-black text-xs px-4 py-1 rounded-full font-semibold">
          Up to 2,000 leads
        </div>

        <h3 className="text-xl font-semibold mb-4 mt-4">Professional</h3>
        <p className="text-4xl font-bold text-cyan-400 mb-6">
          ₹19,999<span className="text-sm text-gray-400">/month</span>
        </p>

        <ul className="space-y-3 text-gray-300 text-sm mb-8">
          <li>✔ Up to 2000 leads/month</li>
          <li>✔ Custom call scripts for pilot review</li>
          <li>✔ Smart Lead Scoring</li>
          <li>✔ WhatsApp template pilot</li>
          <li>✔ CRM Integration</li>
        </ul>

        <a
  href="#demo"
  className="bg-cyan-500 px-6 py-3 rounded-xl inline-block text-center text-black font-semibold hover:opacity-90 transition"
>
  Request demo
</a>
      </div>

      {/* ENTERPRISE */}
      <div className="bg-[#1A1A1A] border border-gray-800 p-8 rounded-2xl">
        <h3 className="text-xl font-semibold mb-4">Enterprise</h3>
        <p className="text-4xl font-bold text-white mb-6">
          Custom
        </p>

        <ul className="space-y-3 text-gray-400 text-sm mb-8">
          <li>✔ Custom lead capacity</li>
          <li>✔ AI configuration review</li>
          <li>✔ Multi-Project Setup</li>
          <li>✔ Custom CRM & API Access</li>
          <li>✔ Priority Support</li>
        </ul>

        <a
  href="#demo"
  className="border border-gray-700 px-6 py-3 rounded-xl inline-block text-center hover:bg-gray-800 transition"
>
  Contact Sales
</a>
      </div>

    </div>
  </div>
</section>

{/* DEMO FORM SECTION */}
<section id="demo" className="scroll-mt-16 py-20 px-6 bg-[#111111]">
  <div className="max-w-3xl mx-auto">

    <h2 className="text-3xl font-bold text-center mb-6">
      Request a free demo
    </h2>

    <p className="text-gray-400 text-center mb-12">
      Share your business details. Our team will contact you to agree on a demo time.
    </p>

    <DemoForm />
    <p className="mt-6 text-center text-slate-300">Prefer WhatsApp? <a className="text-cyan-300 underline" href="https://wa.me/918191065174?text=Hi%20I%20want%20to%20know%20more%20about%20SalesSetu">Talk to Sales</a></p>

  </div>
</section>

</main>
  <Footer />
  </>
);
}
