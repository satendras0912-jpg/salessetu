"use client";
import {
  reviewVoiceResult,
  type ReviewResult,
} from "@/app/dashboard/leads/[leadId]/voice-review";
import { useActionState, useState } from "react";
import { engagementAction } from "@/app/dashboard/leads/[leadId]/engagement-actions";
export type History = {
  id: string;
  channel: string;
  state: string;
  created_at: string;
  body: string | null;
  template: string | null;
};
type Props = {
  leadId: string;
  requestId: string;
  history: History[] | null;
  org: string;
  templates: {
    id: string;
    name: string;
    language: string;
    body: string;
    updated_at: string;
  }[];
  voice: boolean;
  canBlockVoice: boolean;
};
function CallReview({
  org,
  buyer,
  attempt,
}: {
  org: string;
  buyer: string;
  attempt: string;
}) {
  const [result, review, pending] = useActionState<ReviewResult, FormData>(
    reviewVoiceResult,
    { message: "" },
  );
  return (
    <form action={review} className="mt-2 space-y-2">
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="leadId" value={buyer} />
      <input type="hidden" name="attempt" value={attempt} />
      <button
        disabled={pending}
        className="rounded-lg border border-slate-600 px-3 py-2 text-sm text-cyan-200"
      >
        {pending ? "Checking…" : "Review score & permitted transcript"}
      </button>
      <p role="status" className="text-sm">
        {result.message}
      </p>
      {result.summary && (
        <p className="whitespace-pre-wrap break-words text-sm">
          {result.summary}
        </p>
      )}
      {result.transcript && (
        <details>
          <summary className="cursor-pointer text-cyan-200">
            Transcript preview
          </summary>
          <p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-sm">
            {result.transcript}
          </p>
        </details>
      )}
    </form>
  );
}
export default function EngagementPanel({
  leadId,
  requestId,
  history,
  org,
  templates,
  voice,
  canBlockVoice,
}: Props) {
  const [message, action, pending] = useActionState(engagementAction, "");
  const [pick, setPick] = useState("");
  const selected = templates.find((t) => t.id + "@" + t.updated_at === pick);
  const ids = (
    <>
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="requestId" value={requestId} />
    </>
  );
  const button =
    "rounded-xl bg-cyan-300 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50";
  return (
    <section className="space-y-4 rounded-3xl border border-slate-700 bg-slate-900 p-6 text-slate-200">
      <h2 className="text-xl font-semibold text-white">
        Contact history &amp; follow-ups
      </h2>
      {voice && (
        <form action={action}>
          {ids}
          <button
            disabled={pending}
            name="action"
            value="sync"
            className={button}
          >
            Check Bolna result
          </button>
        </form>
      )}
      {canBlockVoice && (
        <details>
          <summary className="cursor-pointer text-amber-200">
            Do not call
          </summary>
          <form action={action} className="mt-3 space-y-3">
            {ids}
            <label className="flex gap-2">
              <input required type="checkbox" name="confirmStop" value="yes" />
              The recipient asked to stop calls. Withdraw permission and block
              this number in this workspace.
            </label>
            <button
              className="rounded-lg border border-amber-400 px-3 py-2 text-amber-200"
              name="action"
              value="stopVoice"
              disabled={pending}
            >
              Block further calls
            </button>
          </form>
        </details>
      )}
      {templates.length > 0 && history ? (
        <form action={action} className="space-y-4">
          {ids}
          <label className="block">
            Approved WhatsApp template
            <select
              required
              name="template"
              value={selected ? pick : ""}
              onChange={(e) => setPick(e.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-600 bg-slate-950 p-3"
            >
              <option value="">Choose a message</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id + "@" + t.updated_at}>
                  {t.name} · {t.language}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <p className="whitespace-pre-wrap break-words rounded-xl bg-emerald-950 p-4">
              {selected.body}
            </p>
          )}
          <label className="block">
            WhatsApp permission record
            <input
              name="proof"
              required
              minLength={10}
              maxLength={300}
              placeholder="Source, date and opt-in reference"
              className="mt-2 block w-full rounded-xl border border-slate-600 bg-slate-950 p-3"
            />
          </label>
          <label className="flex items-start gap-3">
            <input
              required
              type="checkbox"
              className="mt-1"
              name="confirm"
              value="yes"
            />
            I verified this buyer opted in to WhatsApp follow-ups at this number
            and approved sending this template.
          </label>
          <button
            disabled={pending || !selected}
            name="action"
            value="send"
            className={button}
          >
            Send approved WhatsApp template
          </button>
        </form>
      ) : (
        <p>
          WhatsApp sending is off for this lead. It requires an approved
          template, an eligible number and explicit opt-in.
        </p>
      )}
      <p role="status" className="text-cyan-200">
        {pending ? "Checking…" : message}
      </p>
      {!history ? (
        <p>Contact history is unavailable until setup is complete.</p>
      ) : history.length ? (
        <ol>
          {history.map((event) => (
            <li key={event.id} className="border-t border-slate-700 py-3">
              <p>
                {event.channel === "bolna" ? "Bolna" : "WhatsApp"} ·{" "}
                {event.state} {event.template && "· " + event.template}
              </p>
              {event.channel === "bolna" && event.state === "synced" && (
                <CallReview org={org} buyer={leadId} attempt={event.id} />
              )}
              {event.state === "reply" && (
                <p className="break-words text-white">{event.body}</p>
              )}
              <p className="text-sm text-slate-400">
                {new Date(event.created_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p>No pilot contact recorded.</p>
      )}
    </section>
  );
}
