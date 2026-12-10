import Link from "next/link";

export default function CustomerDemoBanner() {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/25 bg-amber-400/10 px-5 py-4 text-sm text-amber-100">
      <div>
        <strong>SalesSetu Customer Demo</strong>
        <p className="mt-1 text-xs leading-5 text-amber-100/75">
          Fictional buyers and inventory. Use sample data while exploring.
          Live calls, messaging and external APIs are disabled.
        </p>
      </div>
      <Link href="/dashboard/demo" className="rounded-lg border border-amber-200/30 px-3 py-2 text-xs font-semibold hover:bg-amber-300/10">
        Start demo walkthrough →
      </Link>
    </div>
  );
}
