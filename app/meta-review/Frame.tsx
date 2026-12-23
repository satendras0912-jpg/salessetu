import type { ReactNode } from "react";
export const primary =
  "rounded-xl bg-cyan-300 text-slate-950 font-semibold px-5 py-3 hover:bg-cyan-200 disabled:opacity-50 disabled:cursor-not-allowed transition-colors";
export const muted = "text-slate-300 text-sm leading-6";
export const title = "font-semibold text-2xl tracking-tight";
export const panel =
  "rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4";
export const label = "text-sm text-cyan-200 font-medium";
export function Frame({
  role,
  children,
  extra,
}: {
  role: string;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#071321] text-white px-4 py-5 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 pb-4">
          <span className={title}>
            Sales<span className="text-cyan-300">Setu</span>
          </span>
          <div className="flex gap-4 items-center text-sm">
            <span>{role}</span>
            <span className="rounded-full bg-emerald-300/10 text-emerald-200 px-3 py-1">
              Test account
            </span>
            {extra}
          </div>
        </header>
        <div className="flex items-center justify-between gap-4 py-5 flex-wrap">
          <h1 className={title}>WhatsApp Business</h1>
          <span className={muted}>Customer sending paused</span>
        </div>
        {children}
      </div>
    </main>
  );
}
export function Template({ count }: { count?: number }) {
  return (
    <div className="rounded-xl p-4 bg-[#050c19] border border-slate-800 space-y-2">
      <div className="flex gap-3 justify-between flex-wrap">
        <strong>hello_world · en_US</strong>
        <span className="text-emerald-300 text-sm">Approved</span>
      </div>
      <p className={muted}>
        Hello World · WhatsApp Business Platform sample message
      </p>
      {count !== undefined && (
        <p className={label}>
          {count} templates returned by Meta · 1 selected for testing
        </p>
      )}
    </div>
  );
}
export function Receipt({ state, time }: { state: string; time: number }) {
  return (
    <div className="rounded-xl bg-[#050c19] p-4 space-y-2">
      <p className={muted}>hello_world · en_US</p>
      <p className="text-2xl font-semibold text-cyan-200 capitalize">
        {state === "held" || state === "ready"
          ? "Awaiting confirmation"
          : state}
      </p>
      <p className={muted}>
        {new Date(time).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}{" "}
        IST
      </p>
      <p className={muted}>
        {state === "accepted"
          ? "The Cloud API accepted this message. Delivery has not been confirmed in SalesSetu."
          : state === "held" || state === "ready"
            ? "Check the existing request. Do not resend."
            : "Status received through the Meta webhook."}
      </p>
    </div>
  );
}
