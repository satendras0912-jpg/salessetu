"use client";
import { useState } from "react";

const scenarios = [
  ["Send details", "Share the floor plan first", "Review the buyer’s WhatsApp permission. Send an approved follow-up once the channel is connected.", "Awaiting reply"],
  ["Call later", "Call tomorrow after 4 pm", "Assign a callback to an advisor. Check calling preferences and confirm a suitable time in IST.", "Callback requested"],
  ["Visit", "Can we see it on Saturday?", "Check availability with the project team. Confirm the time and guide with the buyer before booking.", "Visit requested"],
];

export default function BuyerWalkthrough() {
  const [choice, setChoice] = useState(0);
  const [, quote, action, status] = scenarios[choice];
  return <section aria-label="Interactive sample enquiry" className="min-w-0 rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl sm:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-semibold uppercase tracking-widest text-cyan-300">
      Sample enquiry <span className="rounded-full bg-slate-800 px-3 py-1.5 text-slate-300">No live contact</span>
    </div>
    <h2 className="mt-6 text-2xl font-semibold">3 BHK in Noida</h2>
    <p className="mt-2 text-slate-300">₹95 lakh to ₹1.1 crore · Buying in 3 months</p>
    <p className="mb-3 mt-7 text-sm font-medium">What did the buyer ask for?</p>
    <div className="flex flex-wrap gap-2">{scenarios.map(([name], i) =>
      <button type="button" key={name} aria-pressed={i === choice} onClick={() => setChoice(i)}
        className={`rounded-xl border px-3 py-3 text-sm font-medium ${i === choice ? "border-cyan-300 bg-cyan-300 text-slate-950" : "border-slate-600 hover:border-cyan-300"}`}>{name}</button>)}</div>
    <div aria-live="polite" className="mt-5 rounded-2xl bg-slate-950 p-5">
      <p className="text-lg">“{quote}”</p>
      <p className="mt-4 text-sm font-semibold text-emerald-300">{status}</p>
      <p className="mt-2 text-sm leading-6 text-slate-300">{action}</p>
    </div>
  </section>;
}
