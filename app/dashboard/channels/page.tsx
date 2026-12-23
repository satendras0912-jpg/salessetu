import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { bolnaConfig } from "@/lib/ai-calling/providers/bolna";
import { whatsappConfig, webhookConfig } from "@/lib/engagement/whatsapp";

export const dynamic = "force-dynamic";

async function recentReplies(org: string) {
  if (process.env.ENGAGEMENT_ORG_ID !== org) return null;
  try {
    const rows = await createAdminClient()
      .from("engagement_messages")
      .select("id,lead_id,state,created_at,body")
      .eq("organization_id", org)
      .eq("channel", "whatsapp")
      .in("state", ["reply", "stop"])
      .not("lead_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(25);
    if (rows.error) return null;
    if (!rows.data.length) return [];
    const db = await createClient();
    const leads = await db
      .from("leads")
      .select("id,full_name")
      .eq("organization_id", org)
      .in(
        "id",
        rows.data.map((row) => row.lead_id),
      )
      .is("deleted_at", null);
    if (leads.error) return null;
    const names = new Map(leads.data.map((row) => [row.id, row.full_name]));
    return rows.data
      .filter((row) => names.has(row.lead_id))
      .map((row) => ({ ...row, name: names.get(row.lead_id) }));
  } catch {
    return null;
  }
}

export default async function Channels() {
  const { context } = await requirePermissionAccess({
    allOf: ["dashboard.view", "leads.view"],
  });
  const org = context.organization?.id;
  if (!org || !context.membership?.isOwner) redirect("/unauthorized");
  const voice = bolnaConfig(org);
  const wa = whatsappConfig(org);
  const replies = await recentReplies(org);
  const cards = [
    [
      "Indian AI calling",
      voice
        ? process.env.BOLNA_PILOT_ENABLED === "true"
          ? "Test number enabled"
          : "Pilot paused"
        : "Setup required",
      "Connect a verified +91 line in Bolna. Set up a Hindi or Hinglish agent with recording off. Check the caller ID on your test phone.",
    ],
    [
      "WhatsApp follow-ups",
      wa
        ? "Test number enabled"
        : webhookConfig()?.org === org
          ? "Sending paused"
          : "Setup required",
      "Connect a Meta WhatsApp Business sender. Verify the webhook and get template approval. Check delivery, a reply and STOP on your test phone.",
    ],
  ];
  return (
    <main className="space-y-6 text-slate-100">
      <Link className="text-cyan-300 underline" href="/dashboard">
        ← Dashboard
      </Link>
      <h1 className="text-3xl font-semibold">Calls &amp; WhatsApp</h1>
      <p className="max-w-3xl text-slate-300">
        Owner pilot · One test recipient per channel · 9 am to 7 pm IST. Status
        reflects local configuration. Confirm receipt on the test phone before
        expanding access.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {cards.map(([title, status, help]) => (
          <article
            key={title}
            className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-6"
          >
            <p className="text-sm font-semibold text-amber-200">{status}</p>
            <h2 className="text-xl font-medium">{title}</h2>
            <p className="leading-7 text-slate-300">{help}</p>
            <Link
              href="/dashboard/leads"
              className="inline-block text-cyan-300 underline"
            >
              Open buyer records
            </Link>
          </article>
        ))}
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
      <h2 className="text-xl font-semibold">
        Latest WhatsApp replies and opt-outs
      </h2>
      {replies === null ? (
        <p>
          {webhookConfig()?.org === org
            ? "Could not load replies. Check the channel settings before sending."
            : "Replies will appear here once WhatsApp is connected."}
        </p>
      ) : !replies.length ? (
        <p>No matched replies yet.</p>
      ) : (
        <ol>
          {replies.map((row) => (
            <li className="border-t border-slate-700 py-4" key={row.id}>
              <Link
                href={`/dashboard/leads/${row.lead_id}`}
                className="text-cyan-300 underline"
              >
                {row.name || "View buyer"}
              </Link>
              <p className="mt-1 break-words">
                {row.state === "stop"
                  ? "Buyer opted out. Do not send WhatsApp messages."
                  : row.body}
              </p>
              <p className="mt-2 text-sm text-slate-400">
                {new Date(row.created_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST
              </p>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
