import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createAdminClient } from "@/lib/supabase/admin";

import VoiceSetup from "./voice-setup";
import { channel, waPage } from "@/lib/engagement/workspace";

export const dynamic = "force-dynamic";

export default async function Channels({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; returned?: string }>;
}) {
  const { context } = await requirePermissionAccess({
    allOf: ["dashboard.view", "leads.view"],
  });
  const org = context.organization?.id;
  if (!org || !context.membership?.isOwner || context.membership.organizationId !== org) redirect("/unauthorized");
  const params = await searchParams;
  const wa = await channel(org).catch(() => null);
  const unread = wa
    ? await createAdminClient()
        .from("engagement_messages")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", org)
        .eq("channel", "whatsapp")
        .in("state", ["reply", "stop"])
        .is("wa_reviewed_at", null)
    : null;
  return (
    <main className="space-y-6 text-slate-100">
      <Link className="text-cyan-300 underline" href="/dashboard">
        ← Dashboard
      </Link>
      <h1 className="text-3xl font-semibold">Calls &amp; WhatsApp</h1>
      <p className="max-w-3xl text-slate-300">
        {context.organization?.name} · Owner access · Manual follow-ups from 9
        am to 7 pm IST.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <VoiceSetup
          org={org}
          actor={context.user.id}
          email={context.user.email}
          notice={params.returned === "1" ? "returned" : params.notice}
        />
        <article className="space-y-5 rounded-2xl border border-slate-700 bg-slate-900 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-medium">WhatsApp follow-ups</h2>
            <span className="rounded-full bg-slate-800 px-3 py-1 text-sm text-amber-200">
              {!wa
                ? "Unavailable"
                : wa.active
                  ? "Manual sending on"
                  : wa.account
                    ? "Sending paused"
                    : "Setup required"}
            </span>
          </div>
          <p className="text-slate-300">
            {wa?.account
              ? (wa.account.sandbox
                  ? "Meta test number · "
                  : "Business number · ") + wa.account.display_number
              : "Connect this workspace’s WhatsApp number to receive enquiries."}
          </p>
          <p className="border-t border-slate-700 pt-4 text-sm text-slate-300">
            {unread?.count == null
              ? "Inbox status unavailable"
              : unread.count + " unread messages"}
          </p>
          <Link
            href={waPage}
            className="inline-block rounded-xl bg-emerald-300 px-4 py-3 font-semibold text-slate-950"
          >
            Open WhatsApp inbox →
          </Link>
          <div className="flex flex-wrap gap-5 text-sm text-emerald-300">
            <Link href={waPage + "?view=templates"}>Manage templates</Link>
            <Link href={waPage + "?view=number"}>Number &amp; access</Link>
          </div>
          <p className="text-sm leading-6 text-slate-400">
            Review messages and opt-outs here. Send approved templates from an
            eligible buyer’s record.
          </p>
        </article>
      </div>
      <section className="rounded-2xl border border-slate-700 bg-slate-900/60 p-6">
        <h2 className="text-xl font-semibold">Before the first test</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 leading-7 text-slate-300">
          <li>
            Use one consenting team member’s number.{" "}
            <Link
              className="text-cyan-300 underline"
              href="/dashboard/lead-validation"
            >
              Approve the test lead
            </Link>{" "}
            before contacting them.
          </li>
          <li>
            Record permission for each channel separately. A demo request only
            allows a human callback.
          </li>
          <li>
            Check the outcome in the buyer record. A visit request needs
            confirmation from the buyer and the project team.
          </li>
        </ol>
        <p className="mt-4 text-sm text-amber-200">
          One contact per channel in 24 hours. If a result is unclear, check the
          original provider receipt before trying again.
        </p>
      </section>
    </main>
  );
}
