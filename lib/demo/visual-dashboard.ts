export type DemoLead = {
  id: string; full_name: string | null; lead_status: string;
  lead_temperature: string | null; qualification_status: string;
  qualification_score: number | null; preferred_location: string | null;
  budget_min: number | string | null; budget_max: number | string | null;
  assigned_to: string | null; lead_source_id: string | null;
};
export type DemoTask = { id: string; lead_id: string; title: string; status: string; due_at: string };
export type DemoVisit = { id: string; lead_id: string; title: string; status: string; project_name: string | null; scheduled_start_at: string; outcome: string | null };
export type DemoDeal = { id: string; lead_id: string; status: string; quoted_price_snapshot: number | string | null; agreed_price: number | string | null; booking_probability: number | string | null; next_action_at: string | null };
export type DemoVisualData = {
  generatedAt: string; leads: DemoLead[]; tasks: DemoTask[]; visits: DemoVisit[];
  deals: DemoDeal[]; sources: { id: string; name: string }[];
};
export type DemoStage = "all" | "qualified" | "visit" | "deal" | "won";
export type DemoQueue = "overdue" | "today" | "upcoming";
const OPEN_TASKS = new Set(["pending", "in_progress", "overdue", "rescheduled"]);
const CLOSED_DEALS = new Set(["won", "lost", "cancelled"]);

export function demoAmount(value: number | string | null): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}
export function demoDealValue(deal: DemoDeal) {
  return demoAmount(deal.agreed_price ?? deal.quoted_price_snapshot);
}
export function demoTaskQueue(dueAt: string, now: string): DemoQueue | null {
  const due = Date.parse(dueAt), current = Date.parse(now);
  if (!Number.isFinite(due) || !Number.isFinite(current)) return null;
  if (due < current) return "overdue";
  const indiaDay = (timestamp: number) => Math.floor((timestamp + 330 * 60_000) / 86_400_000);
  return indiaDay(due) === indiaDay(current) ? "today" : "upcoming";
}

/** Count distinct buyers in the selected cohort, never activities as buyers. */
export function summarizeDemoVisuals(data: DemoVisualData, location = "all") {
  const leads = data.leads.filter(lead => location === "all" || lead.preferred_location === location);
  const ids = new Set(leads.map(lead => lead.id));
  const tasks = data.tasks.filter(task => ids.has(task.lead_id));
  const visits = data.visits.filter(visit => ids.has(visit.lead_id));
  const deals = data.deals.filter(deal => ids.has(deal.lead_id));
  const visited = new Set(visits.filter(visit => !["cancelled", "no_show"].includes(visit.status)).map(visit => visit.lead_id));
  const withDeal = new Set(deals.filter(deal => !["lost", "cancelled"].includes(deal.status)).map(deal => deal.lead_id));
  const won = new Set(deals.filter(deal => deal.status === "won").map(deal => deal.lead_id));
  const stageIds: Record<DemoStage, Set<string>> = {
    all: ids, qualified: new Set(leads.filter(lead => lead.qualification_status === "qualified").map(lead => lead.id)),
    visit: visited, deal: withDeal, won,
  };
  const funnel = ([['all', 'Captured'], ['qualified', 'Qualified'], ['visit', 'Visit reached'], ['deal', 'Deal opened'], ['won', 'Won']] as const)
    .map(([key, label]) => ({ key, label, count: stageIds[key].size }));
  const openDeals = deals.filter(deal => !CLOSED_DEALS.has(deal.status));
  const pipelineValue = openDeals.reduce((sum, deal) => sum + demoDealValue(deal), 0);
  const weightedValue = openDeals.reduce((sum, deal) => sum + demoDealValue(deal) * Math.min(100, demoAmount(deal.booking_probability)) / 100, 0);
  const activeTasks = tasks.filter(task => OPEN_TASKS.has(task.status));
  const queues = Object.fromEntries((["overdue", "today", "upcoming"] as const).map(key => [key,
    activeTasks.filter(task => demoTaskQueue(task.due_at, data.generatedAt) === key)
      .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at)),
  ])) as Record<DemoQueue, DemoTask[]>;
  const sources = [...new Set(leads.map(lead => lead.lead_source_id))].map(id => ({
    id: id ?? "unknown", label: data.sources.find(source => source.id === id)?.name ?? "Unattributed",
    count: leads.filter(lead => lead.lead_source_id === id).length,
  })).sort((a, b) => b.count - a.count);
  const upcomingVisits = visits.filter(visit => !["completed", "cancelled", "no_show"].includes(visit.status))
    .sort((a, b) => Date.parse(a.scheduled_start_at) - Date.parse(b.scheduled_start_at));
  return { leads, tasks, visits, deals, stageIds, funnel, openDeals, pipelineValue, weightedValue,
    activeTasks, queues, sources, upcomingVisits,
    hotUnassigned: leads.filter(lead => !lead.assigned_to && lead.lead_temperature === "hot"),
  };
}
