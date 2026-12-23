"use client";
import { useRef, useState } from "react";
import { catalog, testSend, testStatus } from "./actions";
type Catalog = NonNullable<Awaited<ReturnType<typeof catalog>>>;
const button =
  "rounded-xl bg-cyan-300 text-slate-950 px-5 py-3 font-semibold hover:bg-cyan-200 disabled:opacity-50";
const card = "rounded-2xl border border-slate-700 bg-slate-900 p-5";
const label =
  "text-xs font-semibold uppercase tracking-[0.12em] text-slate-400";
export default function ReviewConsole({
  test,
  sender,
  initial,
  time,
}: {
  test: string;
  sender: string;
  initial: string;
  time: string;
}) {
  const auth = useRef(""),
    busy = useRef(false);
  const [step, go] = useState(initial === "ready" ? "access" : "result"),
    [items, save] = useState<Catalog | null>(null),
    [note, set] = useState(""),
    [running, run] = useState(false),
    [yes, confirm] = useState(false),
    [receipt, update] = useState({ state: initial, time });
  async function act(kind: "sync" | "send" | "refresh") {
    if (busy.current) return;
    busy.current = true;
    run(true);
    set("");
    try {
      if (kind === "sync") {
        const response = await catalog(test, auth.current);
        if (!response) {
          auth.current = "";
          go("access");
          set("Check temporary access to the platform test account.");
          return;
        }
        save(response);
        go("templates");
      } else {
        if (kind === "send") {
          if (!yes || !items?.selected) return;
          const result = await testSend(test, auth.current, true);
          if (result === "blocked") {
            set("No new send authorized. Check access and status.");
            return;
          }
          auth.current = "";
          go("result");
        }
        const r = await testStatus(test);
        if (r) update(r);
        else
          set(
            "Session expired. Ask your administrator to check the existing receipt.",
          );
      }
    } catch {
      if (kind === "send") {
        go("result");
        auth.current = "";
      }
      set("Unable to confirm. Refresh the receipt before taking any action.");
    } finally {
      busy.current = false;
      run(false);
    }
  }
  const t = items?.selected;
  return (
    <main className="min-h-screen bg-[#081322] text-white px-4 py-5 sm:px-7">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 pb-4">
          <strong className="text-2xl tracking-tight">
            Sales<span className="text-cyan-300">Setu</span>
          </strong>
          <div className="flex gap-3 items-center text-sm">
            <span>Workspace owner</span>
            <span className="rounded-full bg-cyan-300/10 px-3 py-1.5 text-cyan-200">
              Meta test account
            </span>
          </div>
        </header>
        <div className="flex flex-wrap justify-between gap-4 items-center py-5">
          <h1 className="text-2xl font-semibold">WhatsApp Business</h1>
          <span className="text-sm text-slate-300">
            Customer sending paused
          </span>
        </div>
        <div className="grid gap-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,2fr)]">
          <aside className={card + " space-y-4 self-start"}>
            <p className={label}>Test sender</p>
            <p className="text-lg font-semibold">{sender}</p>
            <ol className="space-y-2">
              {[
                ["sync", "Account"],
                ["templates", "Templates"],
                ["compose", "Send test"],
                ["result", "Receipt"],
              ].map(([key, name], i) => (
                <li
                  key={key}
                  className={
                    "px-3 py-2 rounded-lg text-sm " +
                    (step === key || (step === "access" && i === 0)
                      ? "bg-cyan-300/15 text-cyan-200 font-semibold"
                      : "text-slate-300")
                  }
                >
                  0{i + 1}　{name}
                </li>
              ))}
            </ol>
          </aside>
          <section className={card + " space-y-4 self-start"}>
            {step === "access" && (
              <form
                autoComplete="off"
                onSubmit={(e) => {
                  e.preventDefault();
                  auth.current = String(
                    new FormData(e.currentTarget).get("token") || "",
                  ).trim();
                  e.currentTarget.reset();
                  go("sync");
                  set("");
                }}
                className="space-y-4"
              >
                <h2 className="text-xl font-semibold">
                  Authorize this test session
                </h2>
                <label className="block">
                  Temporary Meta test token
                  <input
                    name="token"
                    required
                    type="password"
                    minLength={40}
                    maxLength={4096}
                    autoComplete="off"
                    className="mt-2 block w-full rounded-xl border border-slate-600 bg-slate-950 p-3"
                  />
                </label>
                <p className="text-sm text-slate-300">
                  Use the platform test account only. The token is cleared after
                  sending or closing the page.
                </p>
                <button className={button}>Continue to account</button>
              </form>
            )}
            {step === "sync" && (
              <>
                <h2 className="text-xl font-semibold">Account and templates</h2>
                <p className="text-slate-300">
                  Check the sender against the WhatsApp Business account and
                  load its current templates and approval status from Meta.
                </p>
                <button
                  className={button}
                  disabled={running}
                  onClick={() => act("sync")}
                >
                  {running ? "Checking Meta…" : "Sync templates from Meta"}
                </button>
              </>
            )}
            {step === "templates" && items && (
              <>
                <div className="flex justify-between items-center gap-2">
                  <h2 className="font-semibold text-xl">Message templates</h2>
                  <span className="text-sm text-emerald-300">
                    Sender verified
                  </span>
                </div>
                <p className="text-slate-300 text-sm">
                  Meta returned {items.count} templates · WhatsApp Cloud API
                </p>
                {t && (
                  <div className="rounded-xl bg-slate-950 p-4 space-y-2">
                    <div className="flex flex-wrap gap-2 justify-between">
                      <strong>
                        {t.name} · {t.language}
                      </strong>
                      <span className="text-emerald-300">Approved</span>
                    </div>
                    <p className="text-sm leading-6 text-slate-200 whitespace-pre-wrap">
                      {t.body}
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap gap-3">
                  {t && (
                    <button className={button} onClick={() => go("compose")}>
                      Use hello_world
                    </button>
                  )}
                  <button
                    className="underline text-sm text-cyan-200"
                    disabled={running}
                    onClick={() => act("sync")}
                  >
                    Refresh from Meta
                  </button>
                </div>
                {!t && (
                  <p>
                    Approved hello_world in en_US is unavailable. Sending is
                    blocked.
                  </p>
                )}
                <details>
                  <summary className="text-sm text-slate-300 cursor-pointer">
                    View template list
                  </summary>
                  {items.templates.map((row) => (
                    <p
                      key={row.name + row.language}
                      className="break-all py-1 text-sm"
                    >
                      {row.name} · {row.language} · {row.state}
                    </p>
                  ))}
                </details>
              </>
            )}
            {step === "compose" && t && (
              <>
                <h2 className="font-semibold text-xl">
                  Send a WhatsApp template
                </h2>
                <p className="text-slate-300">
                  To · Verified test recipient (India)
                </p>
                <div className="rounded-xl bg-slate-950 p-4">
                  <p className="text-emerald-300 text-sm mb-2">
                    {t.name} · {t.language} · Approved
                  </p>
                  <p className="text-sm leading-6 whitespace-pre-wrap">
                    {t.body}
                  </p>
                </div>
                <label className="flex gap-2 items-start text-sm">
                  <input
                    className="mt-1 accent-cyan-300"
                    type="checkbox"
                    checked={yes}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  The test recipient agreed to one Hello World message.
                </label>
                <button
                  className={button}
                  disabled={!yes || running}
                  onClick={() => act("send")}
                >
                  {running ? "Sending once…" : "Send one test message"}
                </button>
              </>
            )}
            {step === "result" && (
              <>
                <p className={label}>WhatsApp delivery</p>
                <h2 className="text-xl font-semibold">hello_world · en_US</h2>
                <p>To · Verified test recipient (India)</p>
                <div className="rounded-xl bg-slate-950 p-4 space-y-2">
                  <p className="capitalize text-2xl font-semibold text-cyan-200">
                    {receipt.state === "held" || receipt.state === "ready"
                      ? "Awaiting confirmation"
                      : receipt.state}
                  </p>
                  <p className="text-sm text-slate-300">
                    {["delivered", "sent", "read", "failed"].includes(
                      receipt.state,
                    )
                      ? "Meta webhook"
                      : "SalesSetu status"}{" "}
                    ·{" "}
                    {new Date(receipt.time).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}{" "}
                    IST
                  </p>
                </div>
                <button
                  className={button}
                  disabled={running}
                  onClick={() => act("refresh")}
                >
                  Refresh receipt
                </button>
              </>
            )}
            {note && (
              <p role="alert" className="text-amber-200">
                {note}
              </p>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
