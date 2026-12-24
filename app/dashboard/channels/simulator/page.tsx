import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { setupFor } from "@/lib/voice/tenant";
import { practiceProjects } from "@/lib/voice/project-catalog.server";
import Simulator from "./Simulator";

export const dynamic = "force-dynamic";

export default async function SimulatorPage() {
  const { context } = await requirePermissionAccess({
    allOf: ["dashboard.view", "leads.view"],
  });
  const org = context.organization?.id;
  if (
    !org ||
    !context.membership?.isOwner ||
    context.membership.organizationId !== org
  )
    redirect("/unauthorized");
  const row = await setupFor(org);
  if (!row || row.organization_id !== org) redirect("/unauthorized");
  return (
    <main className="space-y-4">
      <Link
        className="text-cyan-300 underline"
        href="/dashboard/channels"
        prefetch={false}
      >
        ← Calls &amp; WhatsApp
      </Link>
      <Simulator
        key={org}
        orgName={row.legal_name}
        projects={practiceProjects(org)}
      />
    </main>
  );
}
