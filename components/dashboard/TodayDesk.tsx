import Link from "next/link";
import { getFollowUpWorklist } from "@/lib/follow-ups/worklist-service";
import { parseWorklistFilters } from "@/lib/follow-ups/worklist-contract";
import { getSiteVisitWorklist } from "@/lib/site-visits/worklist-service";
import { parseSiteVisitWorklistFilters } from "@/lib/site-visits/worklist-contract";
import { createAdminClient } from "@/lib/supabase/admin";

type Props = {
  owner: { org: string; actor: string } | null;
  tasks: boolean;
  visits: boolean;
};
async function pending(owner: NonNullable<Props["owner"]>) {
  const result = await createAdminClient().rpc("workspace_whatsapp_inbox", {
    ...owner,
    bucket: "unread",
    digits: "",
    page_no: 0,
  });
  if (result.error) throw Error("Inbox unavailable");
  return Number(result.data?.[0]?.total ?? 0);
}
const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
});
export default async function TodayDesk({ owner, tasks, visits }: Props) {
  if (!tasks && !visits && !owner) return null;
  const [due, late, tours, replies] = await Promise.all([
    tasks
      ? getFollowUpWorklist(parseWorklistFilters({ view: "today" })).catch(
          () => null,
        )
      : null,
    tasks
      ? getFollowUpWorklist(parseWorklistFilters({ view: "overdue" })).catch(
          () => null,
        )
      : null,
    visits
      ? getSiteVisitWorklist(
          parseSiteVisitWorklistFilters({ view: "today" }),
        ).catch(() => null)
      : null,
    owner ? pending(owner).catch(() => null) : null,
  ]);
  const now = due?.now ?? tours?.now ?? new Date().toISOString();
  const rows = [
    ...(due?.tasks ?? []).map((t) => ({
      when: t.due_at,
      title: t.title,
      name: t.leads.full_name ?? t.leads.first_name,
      href: "/dashboard/leads/" + t.lead_id + "#follow-up-task-" + t.id,
      kind: "Task",
      note: t.assigned_to ? "" : "Unassigned",
    })),
    ...(tours?.visits ?? []).map((v) => ({
      when: v.scheduled_start_at,
      title: v.project_name || v.title,
      name: v.leads.full_name ?? v.leads.first_name,
      href: "/dashboard/leads/" + v.lead_id + "#site-visit-" + v.id,
      kind: "Visit",
      note: [v.confirmation_status, v.assigned_agent_name ?? "Unassigned"].join(
        " · ",
      ),
    })),
  ].sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
  const links = [
    ...(tasks
      ? [
          {
            name: "Overdue",
            href: "/dashboard/follow-ups?view=overdue",
            value: late?.total,
          },
          {
            name: "Due today",
            href: "/dashboard/follow-ups?view=today",
            value: due?.total,
          },
        ]
      : []),
    ...(visits
      ? [
          {
            name: "Visits today",
            href: "/dashboard/site-visits?view=today",
            value: tours?.total,
          },
        ]
      : []),
    ...(owner
      ? [
          {
            name: "Unread chats",
            href: "/dashboard/channels/whatsapp?bucket=unread",
            value: replies,
          },
        ]
      : []),
  ];
  const dueNow = late?.tasks[0];
  const firstUpcoming = rows.findIndex(
    (r) => Date.parse(r.when) >= Date.parse(now),
  );
  const start =
    firstUpcoming < 0
      ? Math.max(0, rows.length - 4)
      : Math.max(0, Math.min(firstUpcoming, rows.length - 4));
  return (
    <section
      aria-label="Today desk"
      className="mb-6 space-y-4 rounded-3xl border border-cyan-900 bg-gradient-to-br from-cyan-950 via-slate-900 to-slate-900 p-4 text-slate-100 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-bold">Today</h2>
        <span className="text-sm text-cyan-100">
          {new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            weekday: "short",
            day: "numeric",
            month: "short",
          }).format(new Date(now))}{" "}
          · {clock.format(new Date(now))} IST
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            prefetch={false}
            className="rounded-2xl border border-white/10 bg-slate-950/50 p-3 hover:border-cyan-300"
          >
            <p className="text-sm text-slate-300">{l.name} →</p>
            <b
              className={
                l.value == null
                  ? "text-sm text-amber-200"
                  : l.name === "Overdue" && l.value
                    ? "text-2xl text-amber-300"
                    : "text-2xl text-white"
              }
            >
              {l.value ?? "Unavailable"}
            </b>
          </Link>
        ))}
      </div>
      {dueNow && (
        <Link
          prefetch={false}
          className="block rounded-xl bg-amber-300/10 p-3 text-sm text-amber-100 [overflow-wrap:anywhere]"
          href={
            "/dashboard/leads/" +
            dueNow.lead_id +
            "#follow-up-task-" +
            dueNow.id
          }
        >
          Oldest overdue ·{" "}
          {dueNow.leads.full_name ?? dueNow.leads.first_name ?? "Buyer"} ·{" "}
          {dueNow.title} →
        </Link>
      )}
      <div>
        <h3 className="font-semibold">Today’s schedule</h3>
        <p className="mt-1 text-xs leading-5 text-slate-300">
          Open work across accessible locations. Due today includes overdue
          tasks from today. Open each count for the full list.
        </p>
      </div>
      {rows.slice(start, start + 4).map((r) => (
        <Link
          key={r.href}
          href={r.href}
          prefetch={false}
          className="grid grid-cols-[5rem_minmax(0,1fr)_1rem] items-center gap-2 border-t border-slate-700 py-3 text-sm hover:text-cyan-200"
        >
          <span className="text-cyan-200">
            {clock.format(new Date(r.when))}
            <span className="block text-xs text-slate-300">{r.kind}</span>
          </span>
          <span className="[overflow-wrap:anywhere]">
            <b>
              {r.name || "Buyer"} · {r.title}
            </b>
            <span className="block text-slate-300">
              {[Date.parse(r.when) < Date.parse(now) ? "Past due" : "", r.note]
                .filter(Boolean)
                .join(" · ")
                .replaceAll("_", " ")}
            </span>
          </span>
          <span>→</span>
        </Link>
      ))}
      {(tasks && !due) || (visits && !tours) ? (
        <p role="status">Schedule incomplete. Open the worklists to retry.</p>
      ) : (
        !rows.length && <p>No open items scheduled for today.</p>
      )}
    </section>
  );
}
