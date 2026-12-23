import { voiceSetupAction } from "./actions";
import { setupFor, localPilotReady } from "@/lib/voice/tenant";
import { parentConfig } from "@/lib/voice/vobiz";
import { voiceRoute } from "@/lib/ai-calling/providers/bolna";

const notices = new Map([
  ["prepared", "Business name confirmed in SalesSetu. No details sent."],
  ["review", "Account creation needs review. Contact support before retrying."],
  ["linked", "Workspace linked. Continue to Vobiz for verification."],
  ["wait", "Wait one minute before opening another secure session."],
  ["checked", "Check the latest verification status below."],
  ["bound", "Line paired. Calling stays off until a separate test approval."],
  ["paused", "Test calling paused. Contact support to resume."],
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
  const linked = row.phase === "linked";
  const connected = parent && (!linked || row.parent_auth_id === parent.id);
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
          {row.entity_type.replaceAll("_", " ")} · Hindi · Vobiz + Bolna
        </p>
      </div>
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
        {["review", "creating"].includes(row.phase) && (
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
            {linked ? row.kyc_state : "Not started"}
          </span>
        </h3>
        {!connected ? (
          <p className="text-sm text-amber-200">
            Waiting for the SalesSetu team to connect Vobiz. You can confirm the
            business name now.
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
        {row.pilot_authorized && control("pause", "Pause test calling")}
      </div>
    </article>
  );
}
