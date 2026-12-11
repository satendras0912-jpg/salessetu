import "server-only";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createClient } from "@/lib/supabase/server";
import { getCustomerDemoConfiguration } from "./customer-demo";
import type { DemoVisualData } from "./visual-dashboard";

/** The normal signed-in client and table RLS remain in force for every chart. */
export async function getDemoVisualDashboard(): Promise<DemoVisualData> {
  const demo = getCustomerDemoConfiguration();
  const { context } = await requirePermissionAccess({
    allOf: ["dashboard.view", "leads.view", "followups.view", "site_visits.view", "deals.view"],
  });
  const organizationId = context.organization?.id;
  if (!demo || organizationId !== demo.organizationId) throw new Error("The private demo workspace is required.");
  const supabase = await createClient();
  const results = await Promise.all([
    supabase.from("leads").select("id,full_name,lead_status,lead_temperature,qualification_status,qualification_score,preferred_location,budget_min,budget_max,assigned_to,lead_source_id")
      .eq("organization_id", organizationId).is("deleted_at", null).order("created_at").limit(501),
    supabase.from("follow_up_tasks").select("id,lead_id,title,status,due_at")
      .eq("organization_id", organizationId).is("deleted_at", null).order("due_at").limit(501),
    supabase.from("site_visits").select("id,lead_id,title,status,project_name,scheduled_start_at,outcome")
      .eq("organization_id", organizationId).is("deleted_at", null).order("scheduled_start_at").limit(501),
    supabase.from("deals").select("id,lead_id,status,quoted_price_snapshot,agreed_price,booking_probability,next_action_at")
      .eq("organization_id", organizationId).is("deleted_at", null).order("created_at").limit(501),
    supabase.from("lead_sources").select("id,name")
      .eq("organization_id", organizationId).order("name").limit(501),
  ]);
  if (results.some(result => result.error)) throw new Error("Demo charts could not be loaded. Refresh to retry.");
  if (results.some(result => (result.data?.length ?? 0) > 500)) throw new Error("This demo has exceeded the visual dashboard's 500-record limit. Open the worklists for the full dataset.");
  const [leads, tasks, visits, deals, sources] = results.map(result => result.data ?? []);
  return { generatedAt: new Date().toISOString(), leads, tasks, visits, deals, sources } as unknown as DemoVisualData;
}
