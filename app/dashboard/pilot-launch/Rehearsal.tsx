"use client";
import { useActionState } from "react";
import { rehearse } from "./rehearse";
import { GEO_TAG_LABELS, type GeoTag } from "@/lib/geo/geo-tag-contract";

export default function Rehearsal({
  areas,
  org,
  ready,
}: {
  areas: GeoTag[];
  org: string;
  ready: boolean;
}) {
  const [receipt, run, busy] = useActionState(rehearse, null);
  return (
    <div
      className="mt-5 rounded-2xl border border-cyan-800 bg-cyan-950/40 p-5"
      id="practice"
    >
      <h2 className="text-lg font-bold">4. Rehearse a buyer enquiry</h2>
      <p className="mt-2 text-sm text-slate-300">
        Check one manual area with a fictional buyer. No lead, task, call or
        message is created. This preview resets when you leave.
      </p>
      <form action={run} className="mt-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="workspace" value={org} />
        <label className="grid max-w-full gap-2 text-sm">
          Service area
          <select
            required
            name="area"
            className="min-h-12 max-w-full rounded-lg border border-slate-600 bg-slate-950 px-3"
            disabled={!ready || busy}
          >
            {!areas.length && <option value="">No active route</option>}
            {areas.map((a) => (
              <option key={a} value={a}>
                {GEO_TAG_LABELS[a]}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={!ready || busy}
          className="min-h-12 rounded-xl bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-50"
        >
          {busy ? "Checking…" : "Run practice"}
        </button>
      </form>
      <div className="mt-4 text-sm" role="status">
        {!ready
          ? "Complete steps 1–3 first."
          : busy
            ? "Refreshing workspace settings…"
            : receipt &&
              ("error" in receipt ? (
                <p className="text-amber-200">{receipt.error}</p>
              ) : (
                receipt.org === org && (
                  <div className="space-y-2 text-emerald-200">
                    <h3 className="font-bold">
                      Practice complete · {receipt.location} ·{" "}
                      {receipt.id.slice(0, 8)}
                    </h3>
                    <ol className="list-decimal pl-5">
                      <li>Fictional enquiry received</li>
                      <li>Indian mobile format checked</li>
                      <li>Proposed advisor · {receipt.advisor}</li>
                      <li>
                        Internal review preview ·{" "}
                        {new Date(receipt.due).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}{" "}
                        IST
                      </li>
                    </ol>
                    <p>
                      This confirms a practice route only. Live intake and
                      delivery still need separate verification.
                    </p>
                  </div>
                )
              ))}
      </div>
    </div>
  );
}
