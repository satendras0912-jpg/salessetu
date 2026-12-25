export type SalesLead = {
  attributionLabel?: string; id: string; full_name: string | null; lead_status: string;
  lead_temperature: string | null; qualification_status: string;
  qualification_score: number | null; ai_qualified: boolean | null; preferred_location: string | null;
  budget_min: number | string | null; budget_max: number | string | null;
  created_at: string; first_contacted_at: string | null;
  assigned_to: string | null; lead_source_id: string | null;
};
export type SalesTask = { id: string; lead_id: string; title: string; status: string; due_at: string };
export type SalesVisit = { id: string; lead_id: string; title: string; status: string; project_name: string | null; scheduled_start_at: string; outcome: string | null };
export type SalesDeal = { id: string; lead_id: string; status: string; quoted_price_snapshot: number | string | null; agreed_price: number | string | null; booking_probability: number | string | null; next_action_at: string | null; currency_code: string | null };
export type SalesVisualData = {
  separateTests?: boolean; generatedAt: string; leads: SalesLead[]; tasks: SalesTask[]; visits: SalesVisit[];
  deals: SalesDeal[]; sources: { id: string; name: string }[];
};
export type SalesStage = "all" | "qualified" | "visit" | "deal" | "won";
export type SalesQueue = "overdue" | "today" | "upcoming";
const OPEN_TASKS = new Set(["pending", "in_progress", "overdue", "rescheduled"]);
const CLOSED_DEALS = new Set(["won", "lost", "cancelled"]);

export function salesAmount(value: number | string | null): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}
export function salesDealValue(deal: SalesDeal) {
  return salesAmount(deal.agreed_price ?? deal.quoted_price_snapshot);
}
export function salesTaskQueue(dueAt: string, now: string): SalesQueue | null {
  const due = Date.parse(dueAt), current = Date.parse(now);
  if (!Number.isFinite(due) || !Number.isFinite(current)) return null;
  if (due < current) return "overdue";
  const indiaDay = (timestamp: number) => Math.floor((timestamp + 330 * 60_000) / 86_400_000);
  return indiaDay(due) === indiaDay(current) ? "today" : "upcoming";
}

/** Count distinct buyers in the selected cohort, never activities as buyers. */
export function summarizeSalesVisuals(data: SalesVisualData, location = "all") {
  const leads = data.leads.filter(lead => location === "all" || lead.preferred_location === location);
  const ids = new Set(leads.map(lead => lead.id));
  const tasks = data.tasks.filter(task => ids.has(task.lead_id));
  const visits = data.visits.filter(visit => ids.has(visit.lead_id));
  const deals = data.deals.filter(deal => ids.has(deal.lead_id));
  const visited = new Set(visits.filter(visit => !["cancelled", "no_show"].includes(visit.status)).map(visit => visit.lead_id));
  const withDeal = new Set(deals.filter(deal => !["lost", "cancelled"].includes(deal.status)).map(deal => deal.lead_id));
  const won = new Set(deals.filter(deal => deal.status === "won").map(deal => deal.lead_id));
  const stageIds: Record<SalesStage, Set<string>> = {
    all: ids, qualified: new Set(leads.filter(lead => (lead.ai_qualified || ["qualified", "approved"].includes(lead.qualification_status))).map(lead => lead.id)),
    visit: visited, deal: withDeal, won,
  };
  const funnel = ([['all', 'Captured'], ['qualified', 'Qualified'], ['visit', 'Visit reached'], ['deal', 'Deal opened'], ['won', 'Won']] as const)
    .map(([key, label]) => ({ key, label, count: stageIds[key].size }));
  const openDeals = deals.filter(deal => !CLOSED_DEALS.has(deal.status));
  const inrDeals = openDeals.filter(deal => (deal.currency_code ?? "INR") === "INR");
  const pipelineValue = inrDeals.reduce((sum, deal) => sum + salesDealValue(deal), 0);
  const weightedValue = inrDeals.reduce((sum, deal) => sum + salesDealValue(deal) * Math.min(100, salesAmount(deal.booking_probability)) / 100, 0);
  const activeTasks = tasks.filter(task => OPEN_TASKS.has(task.status));
  const queues = Object.fromEntries((["overdue", "today", "upcoming"] as const).map(key => [key,
    activeTasks.filter(task => salesTaskQueue(task.due_at, data.generatedAt) === key)
      .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at)),
  ])) as Record<SalesQueue, SalesTask[]>;
  const counts = new Map<string, { id: string; label: string; count: number }>();
  const names = new Map(data.sources.map(s => [s.id, s.name]));
  for (const lead of leads) {
    const id = lead.attributionLabel ? "channel:" + lead.attributionLabel : lead.lead_source_id ?? "unknown";
    const label = lead.attributionLabel ?? names.get(lead.lead_source_id ?? "") ?? "Unattributed";
    const row = counts.get(id) ?? {id, label, count: 0};
    row.count++;
    counts.set(id, row);
  }
  const sources = [...counts.values()].sort((a,b) => b.count - a.count);
  const upcomingVisits = visits.filter(visit => !["completed", "cancelled", "no_show"].includes(visit.status))
    .sort((a, b) => Date.parse(a.scheduled_start_at) - Date.parse(b.scheduled_start_at));
  const open = leads.filter(lead => !["booked","lost","duplicate","invalid","archived","unqualified"].includes(lead.lead_status))
    .sort((a,b) => Number(b.lead_temperature === "hot") - Number(a.lead_temperature === "hot") ||
      Date.parse(a.created_at) - Date.parse(b.created_at));
  const attention = {
    unassigned: open.filter(lead => !lead.assigned_to),
    contact: open.filter(lead => !lead.first_contacted_at),
  };
  return { attention, leads, tasks, visits, deals, stageIds, funnel, openDeals, pipelineValue, weightedValue,
    activeTasks, queues, sources, upcomingVisits,
    hotUnassigned: open.filter(lead => !lead.assigned_to && lead.lead_temperature === "hot"),
  };
}

export const SALES_DASHBOARD_PERMISSIONS = ["dashboard.view", "leads.view", "followups.view", "site_visits.view", "deals.view"] as const;

export function canViewSalesDashboard(codes: readonly string[], isOwner: boolean) {
  return isOwner || SALES_DASHBOARD_PERMISSIONS.every(code => codes.includes(code));
}
