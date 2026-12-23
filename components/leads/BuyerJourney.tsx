import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { LeadDetailRecord } from "@/types/lead-detail";

type Access = {
  canViewFollowUps: boolean;
  canViewSiteVisits: boolean;
  canViewActivities?: boolean;
  canViewStatusHistory?: boolean;
};
type Entry = { at: string; label: string; href?: string };
const format = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});
const clean = (s: string) => s.replaceAll("_", " ");
export default async function BuyerJourney({
  lead,
  access,
  org,
  deals,
  financial,
}: {
  lead: LeadDetailRecord;
  access: Access;
  org: string;
  deals: boolean;
  financial: boolean;
}) {
  if (!org || lead.organizationId !== org) return null;
  const entries: Entry[] = [{ at: lead.createdAt, label: "Enquiry captured" }];
  if (lead.firstContactedAt)
    entries.push({
      at: lead.firstContactedAt,
      label: "First contact recorded",
    });
  if (access.canViewActivities)
    for (const a of lead.activities)
      entries.push({
        at: a.completedAt ?? a.startedAt ?? a.createdAt,
        label: clean(a.activityType + " · " + a.status),
      });
  if (access.canViewStatusHistory)
    for (const h of lead.statusHistory)
      entries.push({ at: h.changedAt, label: "Lead · " + clean(h.newStatus) });
  if (access.canViewFollowUps)
    for (const t of lead.followUps)
      entries.push({
        at: t.completedAt ?? t.cancelledAt ?? t.createdAt,
        label: "Task · " + t.title + " · " + clean(t.status),
        href: "#follow-up-task-" + t.id,
      });
  if (access.canViewSiteVisits)
    for (const v of lead.siteVisits)
      entries.push({
        at: v.visitCompletedAt ?? v.scheduledStartAt,
        label:
          "Visit · " +
          (v.projectName || v.title) +
          " · " +
          clean(v.status) +
          (v.visitCompletedAt ? "" : " · scheduled time"),
        href: "#site-visit-" + v.id,
      });
  let partial = false;
  if (deals) {
    try {
      const db = await createClient();
      const result = await db
        .from("deals")
        .select("id,created_at,status,booking_id,won_at")
        .eq("organization_id", org)
        .eq("lead_id", lead.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(21);
      if (result.error) throw Error();
      partial = (result.data?.length ?? 0) > 20;
      const bookings = new Map<string, string>();
      for (const d of (result.data ?? []).slice(0, 20)) {
        const href = "/dashboard/deals/" + d.id;
        if (d.won_at && d.status === "won")
          entries.push({
            at: d.won_at,
            label: d.booking_id ? "Deal won · booking linked" : "Deal won",
            href,
          });
        entries.push({
          at: d.created_at,
          label:
            "Deal opened · now " +
            clean(d.status) +
            (d.booking_id ? " · booking linked" : ""),
          href,
        });
        if (d.booking_id && d.status === "won")
          bookings.set(d.booking_id, href);
      }
      if (financial && bookings.size) {
        const payments = await db
          .from("booking_payment_schedules")
          .select("booking_id,sequence_number,paid_at")
          .eq("organization_id", org)
          .in("booking_id", [...bookings.keys()])
          .not("paid_at", "is", null)
          .order("paid_at", { ascending: false })
          .limit(51);
        if (payments.error) throw Error();
        partial = partial || (payments.data?.length ?? 0) > 50;
        for (const p of (payments.data ?? []).slice(0, 50)) {
          const href = bookings.get(p.booking_id);
          if (href && p.paid_at)
            entries.push({
              at: p.paid_at,
              label: "Payment recorded · instalment " + p.sequence_number,
              href,
            });
        }
      }
    } catch {
      partial = true;
    }
  }
  const sorted = entries
    .filter((e) => Number.isFinite(Date.parse(e.at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <details
      id="journey"
      className="rounded-2xl border border-cyan-900 bg-slate-900 px-5 text-slate-100"
    >
      <summary className="cursor-pointer py-4 font-semibold">
        Buyer journey · {sorted.length} events · {lead.fullName}
      </summary>
      <p className="mb-3 text-sm text-slate-300">
        Accessible events and scheduled visits, latest first · IST. Open a deal
        for booking history and payment details.
      </p>
      {partial && (
        <p className="text-amber-200">
          Some commercial records are missing from this view. Check linked
          deals.
        </p>
      )}
      <ol className="max-h-96 divide-y divide-slate-700 overflow-y-auto">
        {sorted.map((event, i) => (
          <li
            key={i}
            className="grid gap-1 py-3 text-sm sm:grid-cols-[210px_1fr]"
          >
            <time dateTime={event.at} className="text-slate-400">
              {format.format(new Date(event.at))}
            </time>
            {event.href ? (
              <Link
                prefetch={false}
                className="text-cyan-200 underline [overflow-wrap:anywhere]"
                href={event.href}
              >
                {event.label} →
              </Link>
            ) : (
              <span>{event.label}</span>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
