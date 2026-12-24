import Link from "next/link";
import { voiceSetupAction } from "./actions";
import { VoiceControls } from "./voice-controls";
import { setupFor, localPilotReady, voiceMonth } from "@/lib/voice/tenant";
import { parentConfig } from "@/lib/voice/vobiz";
import { voiceRoute } from "@/lib/ai-calling/providers/bolna";

const notices = new Map([
  ["prepared", "Business name confirmed in SalesSetu. No details sent."],
  ["review", "Link not confirmed. Check the existing account below or contact support."],
  ["linked", "Workspace linked. Continue to Vobiz for verification."],
  ["wait", "Wait one minute before opening another secure session."],
  ["checked", "Check the latest verification status below."],
  ["bound", "Line paired. Calling stays off until a separate test approval."],
  ["paused", "New test calls paused."],
  ["saved", "Preferences saved. Check the current pilot status below."],
  [
    "resumed",
    "Owner control enabled for the approved test number. No call was placed.",
  ],
  [
    "unavailable",
    "Could not complete that step. Check the current status or contact support.",
  ],
  [
    "returned",
    "Welcome back. Refresh KYC status to check the provider decision.",
  ],
]);
const card = "space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-6";
export default async function VoiceSetup({
  org,
  actor,
  email,
  notice,
}: {
  org: string;
  actor: string;
  email: string | null;
  notice?: string;
}) {
  const row = await setupFor(org).catch(() => undefined);
  if (!row)
    return (
      <article className={card}>
        <h2 className="text-xl font-medium">Indian AI calling</h2>
        <p className="text-slate-300">
          {row === undefined
            ? "Setup unavailable. Refresh or contact support."
            : "Calling is off. This workspace isn’t enrolled in the pilot."}
        </p>
      </article>
    );
  const parent = parentConfig();
  const usage = await voiceMonth(org).catch(() => null);
  const linked = row.phase === "linked";
  const connected = parent && (!linked || row.parent_auth_id === parent.id);
  const canRecheck =
    row.phase === "review" &&
    row.pending_sub_auth_id &&
    email &&
    parent &&
    parent.id === row.parent_auth_id &&
    row.initiated_by === actor &&
    row.prepared_by === actor;
  const prepared = row.prepared_by === actor;
  const route = voiceRoute(org);
  const ready = row.pilot_authorized && (await localPilotReady(org));
  const message = notices.get(notice ?? "");
  function control(step: string, label: string, confirm?: string) {
    return (
      <form action={voiceSetupAction} className="space-y-3">
        <input type="hidden" name="org" value={org} />
        <input type="hidden" name="step" value={step} />
        {confirm && (
          <>
            <input type="hidden" name="business" value={row?.legal_name} />
            <label className="flex gap-3 text-sm leading-6 text-slate-200">
              <input
                type="checkbox"
                required
                name="confirm"
                value="yes"
                className="mt-1 size-4 shrink-0 accent-cyan-400"
              />
              {confirm}
            </label>
          </>
        )}
        <button
          type="submit"
          className="rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-4 py-2.5 font-medium text-cyan-200 hover:bg-cyan-400/20 focus-visible:outline-2"
        >
          {label}
        </button>
      </form>
    );
  }
  return (
    <article className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-medium">Indian AI calling</h2>
        <span className="rounded-full bg-slate-800 px-3 py-1 text-sm text-amber-200">
          {ready ? "Test recipient only" : "Calling off"}
        </span>
      </div>
      <div>
        <p className="break-words font-medium">{row.legal_name}</p>
        <p className="mt-1 text-sm capitalize text-slate-400">
          {row.entity_type.replaceAll("_", " ")} ·{" "}
          {row.script_style === "hinglish" ? "Hinglish" : "Hindi"} · Vobiz +
          Bolna
        </p>
      </div>
      <Link
        href="/dashboard/channels/simulator"
        prefetch={false}
        className="block rounded-xl border border-cyan-400/40 px-4 py-3 text-cyan-200 hover:bg-cyan-400/10"
      >
        Try AI Calling Simulator →
        <span className="block text-sm text-slate-300">
          Practise with fictional answers. No calls or messages.
        </span>
      </Link>
      {message && (
        <p
          role="status"
          className="rounded-xl bg-slate-800 p-3 text-sm text-cyan-100"
        >
          {message}
        </p>
      )}
      <div className="space-y-3 border-t border-slate-700 pt-4">
        <h3 className="font-semibold">
          1. Business details {linked || prepared ? "· Confirmed" : ""}
        </h3>
        {row.phase === "invited" && !prepared && (
          <>
            <p className="text-sm leading-6 text-slate-300">
              Check the name against the company registration. Contact support
              for corrections. This step only saves your confirmation in
              SalesSetu.
            </p>
            {control(
              "prepare",
              "Confirm business name",
              "I represent this business and its legal name is correct.",
            )}
          </>
        )}
        {row.phase === "invited" &&
          prepared &&
          connected &&
          email &&
          control(
            "start",
            "Create Vobiz sub-account",
            "I agree to share this business name, business type and " +
              email +
              " with Vobiz for a dedicated account and KYC reminders.",
          )}
        {canRecheck ? (
          <>
            <p className="text-sm leading-6 text-amber-200">
              Vobiz returned an account. Check its ownership and KYC status
              before linking. This only reads the existing account. It sends
              no reminders and keeps calling off.
            </p>
            {control("recheck", "Check existing Vobiz account")}
          </>
        ) : ["review", "creating"].includes(row.phase) && (
          <p>
            Account creation needs confirmation. Contact support if this
            continues. Do not create another account.
          </p>
        )}
      </div>
      <div className="space-y-3 border-t border-slate-700 pt-4">
        <h3 className="font-semibold">
          2. Vobiz KYC ·{" "}
          <span className="capitalize">
            {linked
              ? row.kyc_state
              : row.phase === "invited"
                ? "Not started"
                : "Awaiting account check"}
          </span>
        </h3>
        {!connected ? (
          <p className="text-sm text-amber-200">
            Waiting for SalesSetu to confirm the parent account and commercial
            permission. You can confirm the business name now.
          </p>
        ) : !linked ? (
          <p>Complete the business setup first.</p>
        ) : (
          <>
            {row.checked_at && (
              <p className="text-sm text-slate-400">
                Last check{" "}
                {new Date(row.checked_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST
              </p>
            )}
            {row.kyc_state === "failed" && (
              <p role="alert" className="text-sm text-amber-200">
                Open Vobiz to check the rejection reason. Match your registered
                name and document type before correcting the existing
                application. Do not create another account.
              </p>
            )}
            {row.kyc_state === "partial" && (
              <p>Finish the outstanding checks on Vobiz, then refresh here.</p>
            )}
            {row.kyc_state === "review" && (
              <p>
                Verification or carrier clearance needs review. Refresh once or
                contact support.
              </p>
            )}
            {row.calls_blocked &&
              row.kyc_state !== "review" &&
              control(
                "session",
                row.kyc_state === "failed"
                  ? "Correct KYC on Vobiz"
                  : "Continue KYC on Vobiz",
              )}
            {control("refresh", "Refresh KYC status")}
          </>
        )}
        <p className="text-sm leading-6 text-slate-300">
          Submit documents only on the secure Vobiz page. SalesSetu stores the
          verification status and time. Never send documents or OTPs in chat.
        </p>
      </div>
      <div className="space-y-3 border-t border-slate-700 pt-4">
        <h3 className="font-semibold">3. Indian number &amp; AI agent</h3>
        {row.calls_blocked ? (
          <p className="text-sm text-slate-300">
            Unlock after KYC and carrier clearance.
          </p>
        ) : row.connection_id ? (
          <p>
            Paired with +91 ••••••{row.caller_id?.slice(-4)}. Each test needs a
            consenting recipient.
          </p>
        ) : connected && route?.sub === row.sub_auth_id ? (
          control("bind", "Verify and pair number")
        ) : (
          <p>
            Ask the SalesSetu team to connect a dedicated +91 line and Hindi
            agent.
          </p>
        )}
      </div>
      <VoiceControls
        org={org}
        business={row.legal_name}
        usage={usage}
        limit={row.monthly_call_limit}
        style={row.script_style}
        ownerEnabled={row.owner_enabled}
        ready={ready}
        approved={row.pilot_authorized}
        operational={
          !!connected &&
          !!route?.enabled &&
          !!route.target &&
          route.connection === row.connection_id &&
          route.agent === row.agent_ref &&
          route.sub === row.sub_auth_id &&
          route.from === row.caller_id &&
          process.env.BOLNA_PILOT_ENABLED === "true"
        }
      />
    </article>
  );
}
