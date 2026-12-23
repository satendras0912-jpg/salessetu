import "server-only";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createClient } from "@/lib/supabase/server";
import { deriveGeoTag, geoTagLabel } from "@/lib/geo/geo-tag-contract";
import { SALES_DASHBOARD_PERMISSIONS, type SalesVisualData } from "./sales-dashboard-model";

export const DASHBOARD_PAGE_SIZE = 500;
export const DASHBOARD_RECORD_LIMIT = 5000;

export type SalesDashboardSnapshot =
  | { status: "ready"; data: SalesVisualData }
  | { status: "limited" | "unavailable" };

const tables = [
  { name: "leads", fields: "id,full_name,first_name,last_name,lead_status,lead_temperature,qualification_status,qualification_score,ai_qualified,geo_tag,preferred_location,preferred_city,budget_min,budget_max,created_at,first_contacted_at,assigned_to,lead_source_id", softDelete: true },
  { name: "follow_up_tasks", fields: "id,lead_id,title,status,due_at", softDelete: true },
  { name: "site_visits", fields: "id,lead_id,title,status,project_name,scheduled_start_at,outcome", softDelete: true },
  { name: "deals", fields: "id,lead_id,status,quoted_price_snapshot,agreed_price,booking_probability,next_action_at,currency_code", softDelete: true },
  { name: "lead_sources", fields: "id,name", softDelete: false },
] as const;

/** Signed-in reads preserve table RLS, including per-assignee deal visibility. */
export async function getSalesDashboardSnapshot(): Promise<SalesDashboardSnapshot> {
  const { context } = await requirePermissionAccess({ allOf: SALES_DASHBOARD_PERMISSIONS });
  const organizationId = context.organization?.id;
  if (!organizationId) throw new Error("An active organization is required.");

  try {
    const supabase = await createClient();
    const results = await Promise.all(tables.map(async table => {
      const rows: Record<string, unknown>[] = [];
      for (let from = 0; from < DASHBOARD_RECORD_LIMIT; from += DASHBOARD_PAGE_SIZE) {
        let query = supabase.from(table.name).select(table.fields, { count: "exact" })
          .eq("organization_id", organizationId).order("id", { ascending: true });
        if (table.softDelete) query = query.is("deleted_at", null);
        if (table.name === "leads") query = query.neq("lead_status", "archived");
        const { data, error, count } = await query.range(from, from + DASHBOARD_PAGE_SIZE - 1);
        if (error) throw new Error("Snapshot read failed");
        if (count !== null && count > DASHBOARD_RECORD_LIMIT) throw new RangeError("Dashboard record limit");
        const page = (data ?? []) as unknown as Record<string, unknown>[];
        rows.push(...page);
        if (page.length < DASHBOARD_PAGE_SIZE || (count !== null && rows.length >= count)) return rows;
      }
      throw new RangeError("Dashboard record limit");
    }));
    const [rawLeads, tasks, visits, deals, sources] = results;
    const leads = rawLeads.map(lead => {
      const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";
      const location = clean(lead.preferred_location), city = clean(lead.preferred_city);
      return {
        ...lead,
        full_name: clean(lead.full_name) || [clean(lead.first_name), clean(lead.last_name)].filter(Boolean).join(" ") || "Buyer name unavailable",
        preferred_location: geoTagLabel(clean(lead.geo_tag)) || geoTagLabel(deriveGeoTag(location, city)) || location || city || "Location pending",
      };
    });
    return { status: "ready", data: { generatedAt: new Date().toISOString(), leads, tasks, visits, deals, sources } as unknown as SalesVisualData };
  } catch (error) {
    // An incomplete read must not appear as a complete zero-value chart.
    return { status: error instanceof RangeError ? "limited" : "unavailable" };
  }
}
