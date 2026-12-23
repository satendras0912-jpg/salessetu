"use client";
import { useState, useEffect } from "react";
import { manageReview } from "./actions";
export default function Access({
  id,
  end,
  ready,
  recording,
}: {
  id: string;
  end: string | null;
  ready: boolean;
  recording: boolean;
}) {
  const [permit, set] = useState<{ key: string | null; until: string | null }>({
      key: null,
      until: end,
    }),
    [busy, run] = useState(false),
    [confirming, confirm] = useState<"annual" | "issue" | null>(null),
    [status, note] = useState("");
  const active = !!permit.until;
  useEffect(() => {
    if (!permit.key) return;
    const hide = () => {
      set((p) => ({ ...p, key: null }));
      note("Key hidden. Replace it if you no longer have a copy.");
    };
    const timer = window.setTimeout(hide, 120000);
    window.addEventListener("pagehide", hide);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", hide);
    };
  }, [permit.key]);
  async function change(action: "issue" | "annual" | "revoke") {
    if (busy) return;
    if (
      action !== "revoke" &&
      (action === "annual" || active) &&
      confirming !== action
    ) {
      confirm(action);
      return;
    }
    confirm(null);
    run(true);
    note("");
    try {
      const r = await manageReview(id, action, permit.until);
      if (!r) throw Error();
      set(r);
      note(
        r.key
          ? "Key created. Copy it within two minutes. Leaving this screen hides the key."
          : "Access revoked. Previous keys no longer work.",
      );
    } catch {
      note("Could not verify the change. Refresh this page to check access.");
    } finally {
      run(false);
    }
  }
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-xl mx-auto py-10 space-y-6">
        <p className="text-cyan-300 font-semibold">
          SalesSetu · Workspace owner
        </p>
        <h1 className="text-3xl font-semibold">Reviewer access</h1>
        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4">
          <p>
            Share only the test template count, language, approval and send
            status. Reviewers cannot open the CRM or send messages.
          </p>
          <p>
            Sign-in page ·{" "}
            <a className="underline text-cyan-200" href="/meta-review">
              www.salessetu.in/meta-review
            </a>
          </p>
          {recording && (
            <a
              className="block underline text-cyan-200"
              href="/whatsapp-review"
            >
              Open owner recording session
            </a>
          )}
          <p>
            {active
              ? "Active until " +
                new Date(permit.until!).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                }) +
                " IST"
              : ready
                ? "Reviewer access is off."
                : "Access stays off until the owner completes the authorized test."}
          </p>
          {permit.key && (
            <div className="space-y-2">
              <label>
                Private access key
                <input
                  className="block w-full rounded-lg p-3 bg-slate-950"
                  type="password"
                  value={permit.key}
                  readOnly
                  autoComplete="off"
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <button
                onClick={() =>
                  navigator.clipboard
                    .writeText(permit.key!)
                    .then(() => note("Copied. Keep the key private."))
                    .catch(() => note("Select the key and copy it manually."))
                }
                className="underline"
              >
                Copy private key
              </button>
            </div>
          )}
          <p className="text-sm text-slate-300">
            Issue the one-year Meta key immediately before submission. The year
            starts when you create the key. Review sessions last 15 minutes.
            Replacing a key cancels the previous one. Use only the private
            access field in App Review. Never include a key in a video or URL.
          </p>
          {confirming ? (
            <div className="space-y-3 rounded-xl border border-cyan-300/40 p-4">
              <p>
                Give read-only access to test results for{" "}
                {confirming === "annual" ? "one year" : "seven days"}?{" "}
                {active && "This immediately cancels the previous key."}
              </p>
              <div className="flex gap-4">
                <button
                  disabled={busy}
                  className="rounded-lg bg-cyan-300 text-slate-950 px-4 py-2 font-semibold"
                  onClick={() => change(confirming)}
                >
                  Confirm and create key
                </button>
                <button
                  disabled={busy}
                  className="underline"
                  onClick={() => confirm(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-3 flex-wrap">
              {ready && (
                <button
                  disabled={busy}
                  className="rounded-lg border border-cyan-300 px-4 py-3 text-cyan-200 disabled:opacity-50"
                  onClick={() => change("annual")}
                >
                  {active
                    ? "Replace with one-year Meta key"
                    : "Create one-year Meta key"}
                </button>
              )}
              {ready && (
                <button
                  disabled={busy}
                  className="rounded-lg bg-cyan-300 text-slate-950 px-4 py-3 font-semibold"
                  onClick={() => change("issue")}
                >
                  {active
                    ? "Replace with seven-day key"
                    : "Create seven-day key"}
                </button>
              )}
              {active && (
                <button
                  disabled={busy}
                  className="text-red-200 border border-red-300 rounded-lg px-4 py-3"
                  onClick={() => change("revoke")}
                >
                  Revoke access
                </button>
              )}
            </div>
          )}
          <p role="status">{status}</p>
        </div>
      </div>
    </main>
  );
}
