"use client";
import { useActionState } from "react";
import { engagementAction } from "@/app/dashboard/leads/[leadId]/engagement-actions";
export type History = {id:string; channel:string; state:string; created_at:string; body:string|null; template:string|null};
type Props = {leadId:string; requestId:string; history:History[]|null; template:string|null; voice:boolean};
export default function EngagementPanel({leadId,requestId,history,template,voice}:Props) {
  const [message,action,pending] = useActionState(engagementAction,"");
  const ids = <><input type="hidden" name="leadId" value={leadId}/><input type="hidden" name="requestId" value={requestId}/></>;
  const button = "rounded-xl bg-cyan-300 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50";
  return <section className="space-y-4 rounded-3xl border border-slate-700 bg-slate-900 p-6 text-slate-200">
    <h2 className="text-xl font-semibold text-white">Contact history &amp; pilot controls</h2>
    {voice && <form action={action}>{ids}<button disabled={pending} name="action" value="sync" className={button}>Check Bolna result</button></form>}
    {template && history ? <form action={action} className="space-y-4">{ids}
      <label className="block">WhatsApp permission record
        <input name="proof" required minLength={10} maxLength={300} placeholder="Source, date and opt-in reference"
          className="mt-2 block w-full rounded-xl border border-slate-600 bg-slate-950 p-3"/>
      </label>
      <label className="flex items-start gap-3"><input required type="checkbox" className="mt-1" name="confirm" value="yes"/>
        I verified this buyer opted in to WhatsApp follow-ups at this number and approved sending {template}.</label>
      <button disabled={pending} name="action" value="send" className={button}>Send approved WhatsApp template</button>
    </form> : <p>WhatsApp sending is off for this lead. It requires an approved template, an eligible pilot number and explicit opt-in.</p>}
    <p role="status" className="text-cyan-200">{pending?"Checking…":message}</p>
    {!history ? <p>Contact history is unavailable until setup is complete.</p> :
      history.length ? <ol>{history.map(event=><li key={event.id} className="border-t border-slate-700 py-3">
        <p>{event.channel === "bolna" ? "Bolna" : "WhatsApp"} · {event.state} {event.template && "· "+event.template}</p>
        {event.state==="reply" && <p className="break-words text-white">{event.body}</p>}
        <p className="text-sm text-slate-400">{new Date(event.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</p>
      </li>)}</ol> : <p>No pilot contact recorded.</p>}
  </section>;
}
