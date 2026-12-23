"use client";
import { useRef, useState, useEffect, useCallback } from "react";
import { evidence } from "./evidence";
import {
  Frame,
  Template,
  Receipt,
  primary,
  panel,
  muted,
  title,
  label,
} from "./Frame";
type View = NonNullable<Awaited<ReturnType<typeof evidence>>>;
export default function Guest() {
  const [report, show] = useState<View | null>(null),
    [busy, run] = useState(false),
    [note, set] = useState(""),
    [tab, select] = useState("Templates");
  const key = useRef(""),
    generation = useRef(0);
  function clear() {
    generation.current++;
    key.current = "";
    show(null);
    run(false);
    select("Templates");
  }
  const check = useCallback(async (value: string) => {
    const id = ++generation.current;
    set("");
    run(true);
    try {
      const data = await evidence(value);
      if (generation.current !== id) return;
      if (!data || data.valid <= Date.now()) throw Error();
      key.current = value;
      show(data);
    } catch {
      if (generation.current === id) {
        clear();
        set(
          "This key is invalid, expired or unavailable. Ask the owner for access.",
        );
      }
    } finally {
      if (generation.current === id) run(false);
    }
  }, []);
  const expiry = report?.valid;
  useEffect(() => {
    if (!expiry) return;
    function exit() {
      clear();
      set("Session closed. Sign in again to view results.");
    }
    const refresh = window.setInterval(() => {
      if (key.current) void check(key.current);
    }, 30000);
    const end = window.setTimeout(
      exit,
      Math.min(15 * 60000, Math.max(0, expiry - Date.now())),
    );
    window.addEventListener("pagehide", exit);
    return () => {
      clearInterval(refresh);
      clearTimeout(end);
      window.removeEventListener("pagehide", exit);
    };
  }, [expiry, check]);
  return (
    <Frame
      role="Reviewer"
      extra={
        report && (
          <button className="text-cyan-200 underline" onClick={clear}>
            Sign out
          </button>
        )
      }
    >
      {!report ? (
        <form
          className={panel + " mx-auto max-w-lg"}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const v = String(
              new FormData(e.currentTarget).get("key") || "",
            ).trim();
            e.currentTarget.reset();
            void check(v);
          }}
        >
          <p className={label}>Read-only review</p>
          <h2 className={title}>Review test results</h2>
          <p className={muted}>
            Use the private key supplied by the workspace owner to inspect a
            test template and its send status. This session lasts up to 15
            minutes.
          </p>
          <label className="block text-sm">
            Reviewer key
            <input
              type="password"
              name="key"
              autoComplete="off"
              required
              maxLength={64}
              spellCheck={false}
              className="block w-full mt-2 px-4 py-3 bg-slate-950 border border-slate-600 rounded-xl"
            />
          </label>
          <button disabled={busy} className={primary}>
            {busy ? "Checking…" : "Open test results"}
          </button>
          {note && (
            <p role="alert" className="text-amber-200">
              {note}
            </p>
          )}
        </form>
      ) : (
        <div className="grid md:grid-cols-[1fr_2fr] gap-4">
          <aside className={panel}>
            <p className={label}>Read-only review</p>
            {["Templates", "Message receipt"].map((s) => (
              <button
                key={s}
                disabled={busy}
                className={
                  "w-full text-left px-3 py-2 rounded-lg " +
                  (tab === s
                    ? "bg-cyan-300/15 text-cyan-200"
                    : "text-slate-200")
                }
                onClick={() => {
                  select(s);
                  void check(key.current);
                }}
              >
                {s}
              </button>
            ))}
            <p className={muted}>
              Only the test result is shared. Customer information and messaging
              controls are unavailable.
            </p>
          </aside>
          <section className={panel}>
            <h2 className={title}>{tab}</h2>
            {busy ? (
              <p role="status">Checking access…</p>
            ) : tab === "Templates" ? (
              <>
                <Template count={report.count} />
                <p className={muted}>
                  Synced by the workspace owner on{" "}
                  {new Date(report.synced).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}{" "}
                  IST
                </p>
              </>
            ) : (
              <Receipt state={report.state} time={report.updated} />
            )}
          </section>
        </div>
      )}
    </Frame>
  );
}
