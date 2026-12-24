import type { VoiceMonth } from "@/lib/voice/tenant";
import { voiceSetupAction } from "./actions";

export function VoiceControls({
  org,
  usage,
  limit,
  style,
  ownerEnabled,
  operational,
  approved,
  ready,
  business,
}: {
  org: string;
  usage: VoiceMonth | null;
  limit: number;
  style: string;
  ownerEnabled: boolean;
  operational: boolean;
  approved: boolean;
  ready: boolean;
  business: string;
}) {
  const exhausted = !!usage && usage.reserved >= limit;
  const resume = approved && operational && !!usage && !exhausted;
  const hidden = <input type="hidden" name="org" value={org} />;
  const box =
    "mt-1 block w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-slate-100";
  const common =
    "rounded-xl px-4 py-3 text-sm font-semibold focus-visible:outline-2";
  return (
    <section className="space-y-4 border-t border-slate-700 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">4. Usage &amp; limits</h3>
        <span className="text-xs text-slate-300">This month · IST</span>
      </div>
      {usage ? (
        <>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {[
              ["Attempts reserved", usage.reserved + " / " + limit],
              [
                "Talk time",
                Math.floor(usage.seconds / 60) +
                  "m " +
                  (usage.seconds % 60) +
                  "s",
              ],
              ["Bolna cost", "$" + usage.usd.toFixed(4)],
              ["Awaiting results", usage.pending],
              ["Scored calls", usage.scored],
              [
                "Average score",
                usage.average == null ? "—" : usage.average + " / 100",
              ],
              ["Opt-outs", usage.stops],
              ["Attempts left", Math.max(0, limit - usage.reserved)],
            ].map(([name, value]) => (
              <div
                key={name}
                className="min-w-0 rounded-xl bg-slate-950/70 p-3"
              >
                <dt className="text-slate-400">{name}</dt>
                <dd className="mt-1 break-words text-lg font-medium tabular-nums text-slate-100">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {limit > 0 && (
            <progress
              aria-label="Monthly call allowance used"
              className="h-2 w-full accent-cyan-400"
              max={limit}
              value={Math.min(limit, usage.reserved)}
            />
          )}
          <p className="text-xs leading-5 text-slate-300">
            Reported usage only · USD, excluding separate carrier charges. Each
            reserved attempt counts once, including uncertain outcomes. Resets
            on the first of each month.
          </p>
          {usage.missing > 0 && (
            <p className="text-sm text-amber-200">
              Partial totals. {usage.missing} result(s) lack time or cost data.
              Check Bolna before retrying.
            </p>
          )}
        </>
      ) : (
        <p role="alert">
          Usage unavailable. No new tests can be approved here.
        </p>
      )}
      <form action={voiceSetupAction} className="space-y-3">
        {hidden}
        <input type="hidden" name="step" value="settings" />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Monthly attempts
            <input
              type="number"
              min="0"
              max="1000"
              name="cap"
              required
              className={box}
              defaultValue={limit}
            />
          </label>
          <label className="text-sm">
            Agent script
            <select name="style" defaultValue={style} className={box}>
              <option value="hindi">हिंदी</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </label>
        </div>
        <p className="text-sm text-slate-300">
          Zero pauses the pilot. A language change requires a fresh agent check
          and approval.
        </p>
        <button className={common + " bg-cyan-300 text-slate-950"}>
          Save preferences
        </button>
      </form>
      <details className="rounded-xl border border-slate-700 p-3 text-sm leading-6 text-slate-300">
        <summary className="cursor-pointer text-cyan-200">
          Preview saved script · {style === "hinglish" ? "Hinglish" : "हिंदी"}
        </summary>
        <p className="mt-3">
          {style === "hinglish"
            ? "Namaste, main " +
              business +
              " ki Sales Assistant Siya hoon. Yeh ek automated call hai. Aapki property enquiry par baat karne ke liye abhi do minute hain?"
            : "नमस्ते, मैं " +
              business +
              " की सेल्स असिस्टेंट सिया हूँ। यह एक ऑटोमेटेड कॉल है। आपकी प्रॉपर्टी की पूछताछ के बारे में क्या अभी दो मिनट बात कर सकती हूँ?"}
        </p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {(style === "hinglish"
            ? [
                "Kya property enquiry aapne ki thi?",
                "Kis location mein kitne BHK dekh rahe hain?",
                "Total budget range kya hai?",
                "Khud rehne ke liye ya investment?",
                "Kab tak purchase karna chahenge?",
                "Home loan ki zaroorat hogi?",
                "Details, advisor callback ya site visit mein se kya prefer karenge?",
              ]
            : [
                "क्या आपने प्रॉपर्टी के लिए पूछताछ की थी?",
                "किस इलाके में कितने कमरों का घर देख रहे हैं?",
                "आपका कुल बजट कितना है?",
                "खुद रहने के लिए या निवेश के लिए?",
                "कब तक खरीदना चाहते हैं?",
                "क्या होम लोन की ज़रूरत होगी?",
                "पहले जानकारी, सलाहकार से बात या साइट विज़िट में से क्या पसंद करेंगे?",
              ]
          ).map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ol>
        <p className="mt-3">
          Ask one at a time. End on refusal. Honour stop requests. Confirm a
          visit or WhatsApp follow-up separately. The Bolna agent must match
          this script before testing.
        </p>
      </details>
      <div className="rounded-xl bg-slate-800 p-4 text-sm">
        <h4 className="font-semibold">Owner control · Internal test only</h4>
        <p className="my-2 text-slate-200">
          {ready
            ? "Ready for a separately confirmed test."
            : !approved
              ? "Waiting for platform approval. Saving settings cannot enable calls."
              : !operational
                ? "Provider or platform switch is off."
                : !usage
                  ? "Usage check required."
                  : exhausted
                    ? "Monthly allowance unavailable."
                    : ownerEnabled
                      ? "Check the paired line and agent."
                      : "The owner has paused the pilot."}
        </p>
        {ownerEnabled || resume ? (
          <form action={voiceSetupAction} className="space-y-3">
            {hidden}
            <input
              type="hidden"
              name="step"
              value={ownerEnabled ? "pause" : "resume"}
            />
            {!ownerEnabled && (
              <>
                <input type="hidden" name="cap" value={limit} />
                <input type="hidden" name="style" value={style} />
                <label className="flex gap-2">
                  <input type="checkbox" name="confirm" value="yes" required />
                  Allow only the pre-approved team number. No call will start
                  now.
                </label>
              </>
            )}
            <button
              className={common + " border border-cyan-400 text-cyan-200"}
            >
              {ownerEnabled ? "Pause test calls" : "Enable test controls"}
            </button>
          </form>
        ) : null}
      </div>
    </section>
  );
}
