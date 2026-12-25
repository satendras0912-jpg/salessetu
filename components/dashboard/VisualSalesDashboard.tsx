"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { salesAmount, salesDealValue, summarizeSalesVisuals, type SalesQueue, type SalesStage, type SalesVisualData } from "@/lib/analytics/sales-dashboard-model";

const COLORS = ["#22d3ee", "#a78bfa", "#34d399", "#fbbf24", "#fb7185", "#fb923c"];
const panel = "rounded-3xl border border-slate-800 bg-slate-900/75 p-5 sm:p-6";
const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
const money = (value: number) => value >= 10_000_000 ? `₹${(value / 10_000_000).toFixed(2)} Cr` : value >= 100_000 ? `₹${(value / 100_000).toFixed(1)} L` : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
const dealMoney = (value: number, currency: string | null) => !currency || currency === "INR" ? money(value) : new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value);
const time = (value: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(value));

export default function VisualSalesDashboard({ data, organizationName }: { data: SalesVisualData; organizationName: string }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [location, setLocation] = useState("all");
  const [focus, setFocus] = useState<"unassigned" | "contact">("unassigned");
  const [stage, setStage] = useState<SalesStage>("all");
  const [queue, setQueue] = useState<SalesQueue>("today");
  const model = summarizeSalesVisuals(data, location);
  const locations = [...new Set(data.leads.map(lead => lead.preferred_location).filter((value): value is string => Boolean(value)))].sort();
  const focusedLeads = model.leads.filter(lead => model.stageIds[stage].has(lead.id));
  const leadName = (id: string) => model.leads.find(lead => lead.id === id)?.full_name ?? "Buyer name unavailable";
  const lanes = [
    { name: "Open", statuses: ["draft", "open"], color: "bg-cyan-400" },
    { name: "Negotiation", statuses: ["negotiation"], color: "bg-violet-400" },
    { name: "Review", statuses: ["commercial_review", "approved", "booking_ready"], color: "bg-amber-400" },
    { name: "Won", statuses: ["won"], color: "bg-emerald-400" },
  ];
  const chartSources = model.sources.length > 6 ? [...model.sources.slice(0, 5), { id: "summary-other", label: "Other sources", count: model.sources.slice(5).reduce((sum, source) => sum + source.count, 0) }] : model.sources;
  const selectedFunnel = model.funnel.find(item => item.key === stage)!;
  return (
    <section className="space-y-6 text-slate-100">
      <header className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[.18em] text-cyan-300">{organizationName}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Sales command centre</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-slate-300">See your pipeline. Focus on the next action.</p>
        </div>
        <button type="button" onClick={() => startRefresh(() => router.refresh())} disabled={refreshing} className="rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 text-sm font-medium hover:border-cyan-400 disabled:opacity-60">{refreshing ? "Refreshing data…" : "Refresh data"}</button>
      </header>
      {data.separateTests && <div className="flex flex-wrap justify-between gap-2 text-sm text-slate-300">
        <span>Active enquiries · Test records excluded · Buyer identity may still need verification</span>
        <Link className="text-cyan-300 underline" href="/dashboard/leads?group=test&includeArchived=true">View test records →</Link>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link href="/dashboard/analytics/attribution" className="text-sm font-medium text-cyan-300 underline underline-offset-4">Open attribution report</Link>
        <p className="text-sm text-slate-400">Workspace records · {time(data.generatedAt)} IST</p>
      </div>
        <div className="relative w-fit max-w-full">
          <label htmlFor="sales-location" className="sr-only">Location</label>
          <select id="sales-location" value={location} onChange={event => { setLocation(event.target.value); setStage("all"); }} className="max-w-full appearance-none rounded-full border border-cyan-300/70 bg-slate-900 py-2.5 pl-4 pr-11 text-base text-cyan-200 outline-none transition hover:border-cyan-300 focus-visible:ring-2 focus-visible:ring-cyan-300">
            <option value="all">All locations</option>
            {locations.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-200"><path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Sales summary">
          {[
            { title: "Buyer enquiries", value: String(model.leads.length), note: `${model.stageIds.qualified.size} qualified buyers`, color: "from-cyan-400" },
            { title: "Open pipeline (INR)", value: money(model.pipelineValue), note: `${model.openDeals.filter(deal => (deal.currency_code ?? "INR") === "INR").length} INR opportunities`, color: "from-violet-400" },
            { title: "Next actions", value: String(model.activeTasks.length), note: `${model.queues.overdue.length} overdue · ${model.queues.today.length} later today`, color: "from-amber-400" },
            { title: "Visits to coordinate", value: String(model.upcomingVisits.length), note: `${model.visits.filter(visit => visit.status === 'completed').length} visits completed`, color: "from-emerald-400" },
          ].map(metric => <article key={metric.title} className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-5"><div className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${metric.color} to-transparent`} /><p className="text-sm text-slate-300">{metric.title}</p><p className="mt-3 text-3xl font-semibold tabular-nums">{metric.value}</p><p className="mt-2 text-sm text-slate-400">{metric.note}</p></article>)}
        </div>
        <section className={panel} aria-label="Lead follow-up priorities">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-xl font-semibold">Needs attention</h2>
            <Link className="text-sm text-amber-200 underline" href="/dashboard/follow-ups?view=overdue">Review overdue tasks ({model.queues.overdue.length})</Link>
          </div>
          <div className="my-4 flex flex-wrap gap-3">
            {([["unassigned","No advisor"], ["contact","First contact unrecorded"]] as const).map(([key, title]) =>
              <button key={key} type="button" aria-pressed={focus === key} onClick={() => setFocus(key)}
                className={`rounded-xl border px-4 py-3 text-sm ${focus === key ? "border-cyan-300 bg-cyan-400/10 text-cyan-200" : "border-slate-600"}`}>
                {title} · {model.attention[key].length}
              </button>)}
          </div>
          <p className="mb-3 text-sm text-slate-400">Hot buyers first, then oldest enquiries. Check activity before contacting a buyer.</p>
          <div aria-live="polite" className="max-h-72 overflow-y-auto">
            {model.attention[focus].map(lead => <Link key={lead.id} href={`/dashboard/leads/${lead.id}`}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-700 py-3 hover:text-cyan-200">
              <span>{lead.full_name} · {lead.preferred_location}</span>
              <span className="text-sm text-cyan-200">{label(lead.lead_temperature ?? "Unrated")} · {time(lead.created_at)} IST →</span>
            </Link>)}
            {!model.attention[focus].length && <p>No open enquiries in this group.</p>}
          </div>
        </section>
        <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr]">
          <section className={panel} aria-label="Interactive buyer funnel">
            <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">Buyer journey</h2><span className="rounded-full bg-cyan-400/10 px-3 py-1 text-sm text-cyan-200">Click a stage</span></div>
            <p className="mt-2 text-sm leading-6 text-slate-400">Distinct buyers at each milestone. Visit counts include planned and completed visits.</p>
            <div className="mt-6 space-y-3">
              {model.funnel.map((item, index) => {
                const percent = model.leads.length ? Math.round(item.count / model.leads.length * 100) : 0;
                return <button type="button" key={item.key} aria-pressed={stage === item.key} onClick={() => setStage(item.key)} className={`flex w-full items-center gap-4 rounded-xl p-2 text-left transition ${stage === item.key ? "bg-slate-800 ring-1 ring-cyan-300/50" : "hover:bg-slate-800/60"}`}>
                  <span className="w-24 shrink-0 text-sm text-slate-200">{item.label}</span>
                  <span className="relative h-10 flex-1 overflow-hidden rounded-lg bg-slate-950"><span className="absolute inset-y-0 left-0 rounded-lg transition-all duration-500" style={{ width: `${percent}%`, background: COLORS[index], opacity: .85 }} /><span className="absolute inset-0 flex items-center px-3 text-sm font-semibold text-white [text-shadow:0_1px_4px_#020617]">{item.count} <span className="ml-auto">{percent}%</span></span></span>
                </button>;
              })}
            </div>
            <p className="mt-5 text-sm text-slate-400">{model.leads.length ? Math.round(model.stageIds.deal.size / model.leads.length * 100) : 0}% of this cohort has an open or won deal.</p>
          </section>
          <section className={panel} aria-label="Lead source chart">
            <h2 className="text-xl font-semibold">Where buyers come from</h2><p className="mt-2 text-sm text-slate-400">Source mix for the selected locations.</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-6">
              <div className="relative h-44 w-44 shrink-0">
                <svg viewBox="0 0 120 120" role="img" aria-label={chartSources.map(source => `${source.label}: ${source.count}`).join(', ') || 'No buyer sources'} className="h-full w-full -rotate-90">
                  <circle cx="60" cy="60" r="45" fill="none" stroke="#1e293b" strokeWidth="13" />
                  {chartSources.map((source, index) => { const length = model.leads.length ? source.count / model.leads.length * 282.743 : 0; const start = model.leads.length ? chartSources.slice(0, index).reduce((sum, item) => sum + item.count, 0) / model.leads.length * 282.743 : 0; return <circle key={source.id} cx="60" cy="60" r="45" fill="none" stroke={COLORS[index % COLORS.length]} strokeWidth="13" strokeDasharray={`${Math.max(0, length - 2)} ${282.743 - Math.max(0, length - 2)}`} strokeDashoffset={-start} />; })}
                </svg>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="text-3xl">{model.leads.length}</strong><span className="mt-1 text-sm text-slate-400">enquiries</span></div>
              </div>
              <ul className="min-w-40 flex-1 space-y-4">{chartSources.map((source, index) => <li key={source.id} className="flex items-center gap-3 text-sm"><span className="h-3 w-3 shrink-0 rounded" style={{ background: COLORS[index % COLORS.length] }} /><span className="flex-1 text-slate-200">{source.label}</span><strong>{source.count}</strong><span className="w-10 text-right text-slate-400">{model.leads.length ? Math.round(source.count / model.leads.length * 100) : 0}%</span></li>)}</ul>
            </div>
          </section>
        </div>
        <section className={panel} aria-live="polite" aria-label="Buyers in selected funnel stage">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">{selectedFunnel.label}: {focusedLeads.length} buyers</h2><p className="mt-2 text-sm text-slate-400">{focusedLeads.length > 12 ? `Showing 12 of ${focusedLeads.length} buyers. Open lead operations for the full list.` : "Open a buyer to explore the next sales decision."}</p></div><Link href="/dashboard/leads" className="text-sm font-medium text-cyan-300 underline underline-offset-4">All lead operations</Link></div>
          {focusedLeads.length ? <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{focusedLeads.slice(0, 12).map(lead => <Link key={lead.id} href={`/dashboard/leads/${lead.id}`} className="rounded-2xl border border-slate-700 bg-slate-950/60 p-4 transition hover:border-cyan-400 focus-visible:outline-2 focus-visible:outline-cyan-300"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{lead.full_name ?? "Buyer name unavailable"}</h3><span className={`rounded-full px-2.5 py-1 text-xs ${lead.lead_temperature === 'hot' ? 'bg-rose-400/10 text-rose-300' : 'bg-slate-800 text-slate-300'}`}>{label(lead.lead_temperature ?? 'Unrated')}</span></div><p className="mt-3 text-sm text-slate-300">{lead.preferred_location ?? "Location pending"} · {lead.budget_max == null ? "Budget pending" : money(salesAmount(lead.budget_max))}</p><div className="mt-3 flex items-center justify-between gap-2 text-sm"><span className="text-cyan-200">{label(lead.lead_status)}</span><span className="text-slate-400">Score {lead.qualification_score ?? '—'}</span></div></Link>)}</div> : <p className="mt-5 rounded-xl border border-dashed border-slate-700 p-6 text-base text-slate-300">No buyers at this stage yet. Choose another stage to explore the current opportunities.</p>}
        </section>
        <section className={panel} aria-label="Visual deal pipeline">
          <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-xl font-semibold">Deal pipeline</h2><p className="mt-2 text-sm text-slate-400">INR quoted or agreed value · weighted outlook {money(model.weightedValue)}</p></div><Link href="/dashboard/deals" className="text-sm font-medium text-cyan-300 underline underline-offset-4">Open deal room</Link></div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">{lanes.map(lane => { const deals = model.deals.filter(deal => lane.statuses.includes(deal.status)); return <div key={lane.name} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4"><div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-medium"><span className={`h-2.5 w-2.5 rounded-sm ${lane.color}`} />{lane.name}</h3><span className="text-sm text-slate-400">{deals.length}</span></div><p className="mt-2 text-sm text-slate-400">{`${deals.length} ${deals.length === 1 ? "opportunity" : "opportunities"}`}</p><div className="mt-4 space-y-3">{deals.slice(0, 4).map(deal => <Link href={`/dashboard/deals/${deal.id}`} key={deal.id} className="block rounded-xl border border-slate-700 bg-slate-900 p-4 transition hover:border-cyan-400"><p className="font-medium">{leadName(deal.lead_id)}</p><p className="mt-3 text-lg font-semibold">{dealMoney(salesDealValue(deal), deal.currency_code)}</p><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-700"><div className={`h-full rounded-full ${lane.color}`} style={{ width: `${Math.min(100, salesAmount(deal.booking_probability))}%` }} /></div><p className="mt-2 text-sm text-slate-400">{salesAmount(deal.booking_probability)}% booking probability</p>{deal.next_action_at && <p className="mt-3 text-sm text-cyan-200">Next: {time(deal.next_action_at)} IST</p>}</Link>)}{deals.length > 4 && <p className="text-sm text-slate-400">Showing 4 of {deals.length}. Open the deal room for all opportunities.</p>}{!deals.length && <p className="rounded-xl border border-dashed border-slate-800 p-4 text-sm text-slate-500">No deals here yet</p>}</div></div>; })}</div>
          <p className="mt-4 text-sm text-slate-400">Weighted outlook uses the recorded probability; it is an estimate, not collected revenue.</p>
        </section>
        <div className="grid gap-5 xl:grid-cols-2">
          <section className={panel} aria-label="Follow-up action chart"><h2 className="text-xl font-semibold">Next-action radar</h2><p className="mt-2 text-sm text-slate-400">Open tasks, grouped by India time.</p><div className="mt-5 grid grid-cols-3 gap-2">{([['overdue','Overdue'],['today','Today'],['upcoming','Upcoming']] as const).map(([key,title]) => <button key={key} type="button" aria-pressed={queue === key} onClick={() => setQueue(key)} className={`rounded-xl border p-3 text-left ${queue === key ? 'border-amber-300/70 bg-amber-400/10' : 'border-slate-700 bg-slate-950/50'}`}><span className="text-sm text-slate-300">{title}</span><strong className="mt-2 block text-2xl">{model.queues[key].length}</strong><span className="mt-3 block h-1.5 rounded-full bg-slate-800"><span className="block h-full rounded-full bg-amber-300" style={{width:`${model.activeTasks.length ? model.queues[key].length / model.activeTasks.length * 100 : 0}%`}} /></span></button>)}</div><div className="mt-4 space-y-2" aria-live="polite">{model.queues[queue].slice(0, 5).map(task => <Link href={`/dashboard/leads/${task.lead_id}#follow-up-task-${task.id}`} key={task.id} className="block rounded-xl border border-slate-800 p-4 hover:border-amber-300/60"><p className="font-medium">{task.title}</p><p className="mt-2 text-sm text-slate-300">{leadName(task.lead_id)}</p><p className="mt-1 text-sm text-slate-400">{time(task.due_at)} IST</p></Link>)}{model.queues[queue].length > 5 && <p className="text-sm text-slate-400">Showing 5 of {model.queues[queue].length}. Open the worklist for all tasks.</p>}{!model.queues[queue].length && <p className="py-5 text-base text-slate-400">No {queue} tasks in this cohort.</p>}</div><Link href={`/dashboard/follow-ups?view=${queue}`} className="mt-4 inline-block text-sm font-medium text-cyan-300 underline underline-offset-4">Open {queue} worklist</Link></section>
          <section className={panel} aria-label="Visit and priority briefing"><h2 className="text-xl font-semibold">Visit desk</h2><p className="mt-2 text-sm text-slate-400">Keep the next family visit moving.</p><div className="mt-5 space-y-3">{model.upcomingVisits.slice(0,3).map(visit => <Link href={`/dashboard/leads/${visit.lead_id}#site-visit-${visit.id}`} key={visit.id} className="flex gap-4 rounded-xl border border-slate-800 p-4 hover:border-emerald-400/60"><span className="mt-1 h-10 w-1 shrink-0 rounded-full bg-emerald-400"/><div><p className="font-medium">{leadName(visit.lead_id)}</p><p className="mt-2 text-sm text-slate-300">{visit.project_name ?? visit.title}</p><p className="mt-1 text-sm text-emerald-200">{time(visit.scheduled_start_at)} IST · {label(visit.status)}</p></div></Link>)}{!model.upcomingVisits.length && <p className="py-5 text-base text-slate-400">No active visits in this cohort.</p>}</div><Link href="/dashboard/site-visits" className="mt-4 inline-block text-sm font-medium text-cyan-300 underline underline-offset-4">Open visit worklist</Link><aside className="mt-6 rounded-2xl border border-violet-400/30 bg-violet-400/5 p-5"><p className="text-sm font-semibold uppercase tracking-wider text-violet-300">Priority briefing</p><p className="mt-3 text-base leading-7 text-slate-200">{model.hotUnassigned.length} hot {model.hotUnassigned.length === 1 ? "buyer needs" : "buyers need"} an advisor. {model.queues.overdue.length} {model.queues.overdue.length === 1 ? "follow-up needs" : "follow-ups need"} attention.</p><p className="mt-3 text-sm leading-6 text-slate-400">Priorities from saved workspace records. Open a buyer or worklist to take the next action.</p></aside></section>
        </div>
    </section>
  );
}
