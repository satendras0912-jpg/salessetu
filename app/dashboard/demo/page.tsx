import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { getCustomerDemoConfiguration } from "@/lib/demo/customer-demo";

export const metadata = { title: "Customer Demo | SalesSetu", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const steps = [
  { title: "Understand the buyer", description: "Open Demo Vikram Sethi. Review requirement, budget, qualification and the activity timeline. New sample enquiries are also available for triage.", href: "/dashboard/leads", label: "Explore sample leads" },
  { title: "Keep the next action clear", description: "Complete a sample follow-up with an outcome note, then schedule the next conversation.", href: "/dashboard/follow-ups", label: "Open follow-ups" },
  { title: "Coordinate a family visit", description: "Open a scheduled sample visit, check in and record the buyer’s response using the real operational controls.", href: "/dashboard/site-visits", label: "Open site visits" },
  { title: "Review the opportunity", description: "Inspect a sample deal, its offer and status history. Commercial approvals and booking confirmation remain presenter-controlled.", href: "/dashboard/deals", label: "Open deal room" },
  { title: "Connect a buyer to inventory", description: "Inspect the fictional Demo Aster projects and available units. All quoted prices and project details are illustrative.", href: "/dashboard/inventory", label: "Explore sample inventory" },
];

export default async function CustomerDemoPage() {
  const demo = getCustomerDemoConfiguration();
  if (!demo) notFound();
  const { context } = await requirePermissionAccess({ allOf: ["dashboard.view"] });
  if (context.organization?.id !== demo.organizationId) notFound();
  return (
    <section className="space-y-6 text-slate-100">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.2em] text-cyan-300">Your SalesSetu walkthrough</p>
        <h1 className="mt-3 text-3xl font-semibold">One buyer. A connected sales journey.</h1>
        <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-400">Explore the existing app with fictional data in an isolated staging workspace. Changes are saved to the demo database through the normal SalesSetu permissions and operations.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {steps.map((step, index) => (
          <article key={step.href} className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <span className="text-xs font-semibold text-cyan-400">STEP {index + 1}</span>
            <h2 className="mt-3 text-lg font-semibold">{step.title}</h2>
            <p className="mt-2 text-sm leading-7 text-slate-400">{step.description}</p>
            <Link className="mt-5 inline-flex rounded-lg border border-cyan-500/30 px-4 py-2 text-sm text-cyan-200 hover:bg-cyan-400/10" href={step.href}>{step.label} →</Link>
          </article>
        ))}
      </div>
    </section>
  );
}
