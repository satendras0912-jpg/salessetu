import Link from "next/link";
import { pilotSetup } from "./readiness";
import Rehearsal from "./Rehearsal";
import { GEO_TAG_LABELS } from "@/lib/geo/geo-tag-contract";

export const dynamic = "force-dynamic";

export default async function PilotLaunchPage() {
  const state = await pilotSetup();
  const steps = [
    {
      label: "Activate your team",
      note: "Active sales agents",
      count: state.agents,
      link: "/dashboard/team",
      action: "Manage team",
    },
    {
      label: "Add a project and available stock",
      note: "Available units open for sale",
      count: state.units,
      link: "/dashboard/inventory",
      action: "Set up inventory",
    },
    {
      label: "Review manual coverage",
      note: "Areas mapped to active advisors",
      count: state.routes.length,
      link: "/dashboard/follow-ups/team-onboarding",
      action: "Configure coverage",
    },
  ];
  const next = steps.findIndex((s) => !s.count);
  const count = steps.filter((s) => s.count > 0).length;
  return (
    <div className="space-y-5 text-slate-100">
      <header className="rounded-3xl border border-slate-700 bg-slate-900 p-6">
        <p className="text-sm font-medium text-cyan-200">
          Owner setup · {state.name}
        </p>
        <h1 className="mt-2 text-3xl font-semibold">Set up your workspace</h1>
        <p className="my-3 text-slate-300">
          {count} of 3 setup checks passed. Next step ·{" "}
          {steps[next]?.label ?? "Run a practice enquiry"}
        </p>
        <progress
          aria-label="Workspace setup"
          className="w-full accent-cyan-400"
          max={3}
          value={count}
        />
      </header>
      <ol className="divide-y divide-slate-700 rounded-2xl bg-slate-900 px-5">
        {steps.map((s, i) => (
          <li
            key={s.link}
            className="flex flex-wrap items-center justify-between gap-4 py-5"
          >
            <div>
              <h2 className="font-semibold">
                {i + 1}. {s.label} {s.count > 0 ? "· Done" : ""}
              </h2>
              <p className="mt-1 text-sm text-slate-300">
                {s.note} · {s.count}
              </p>
              {i === 2 && (
                <p className="text-sm text-cyan-200">
                  {state.routes
                    .map((r) => GEO_TAG_LABELS[r.geoTag])
                    .join(" · ")}
                </p>
              )}
            </div>
            <Link
              href={s.link}
              className="rounded-xl border border-cyan-700 px-4 py-3 text-sm font-semibold text-cyan-200"
            >
              {s.action} →
            </Link>
          </li>
        ))}
      </ol>
      <Rehearsal
        key={state.org}
        org={state.org}
        ready={count === 3}
        areas={state.routes.map((r) => r.geoTag)}
      />
      <p className="text-sm text-amber-200">
        Only the selected area is checked in practice. Confirm every service
        area and the real intake route separately before rollout. Existing leads
        never count as a test.
      </p>
    </div>
  );
}
