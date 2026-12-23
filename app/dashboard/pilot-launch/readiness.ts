import "server-only";
import { redirect } from "next/navigation";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createClient } from "@/lib/supabase/server";
import { getGeoCoverageOverview } from "@/lib/geo/geo-coverage-service";

export async function pilotSetup() {
  const { context } = await requirePermissionAccess({
    allOf: ["dashboard.view", "leads.view", "followups.view"],
  });
  const org = context.organization?.id;
  if (
    !org ||
    !context.membership?.isOwner ||
    context.membership.organizationId !== org
  )
    redirect("/unauthorized");
  const db = await createClient();
  const [agents, stock, coverage] = await Promise.all([
    db.rpc("list_organization_sales_agents", { p_organization_id: org }),
    db
      .from("inventory_units")
      .select("id,projects!inner(id)", { count: "exact", head: true })
      .eq("organization_id", org)
      .eq("projects.organization_id", org)
      .is("projects.deleted_at", null)
      .is("deleted_at", null)
      .eq("unit_status", "available")
      .eq("sales_status", "open"),
    getGeoCoverageOverview(),
  ]);
  if (agents.error || stock.error)
    throw Error("Could not confirm team or inventory. Refresh to retry.");
  const members = new Set<string>(
    (agents.data ?? [])
      .filter(
        (a: { membership_status: string; agent_status: string | null }) =>
          a.membership_status === "active" && a.agent_status === "active",
      )
      .map((a: { user_id: string }) => a.user_id),
  );
  const routes = coverage.queues.filter(
    (q) =>
      q.status === "active" &&
      !q.autoAssignmentEnabled &&
      q.assignmentAgentUserId &&
      members.has(q.assignmentAgentUserId),
  );
  return {
    org,
    name: context.organization?.name ?? "Workspace",
    agents: members.size,
    units: stock.count ?? 0,
    routes,
  };
}
