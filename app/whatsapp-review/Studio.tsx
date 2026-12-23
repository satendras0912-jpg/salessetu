"use client";
import { useState, useRef, useEffect } from "react";
import {
  Frame,
  Template,
  Receipt,
  primary,
  panel,
  muted,
  title,
  label,
} from "../meta-review/Frame";
import {
  loginForTest,
  recordingCatalog,
  recordingStatus,
} from "./access/actions";
import { testSend } from "./actions";

type FB = {
  init(o: object): void;
  login(
    callback: (r: {
      authResponse?: { code?: string; accessToken?: string };
    }) => void,
    options: object,
  ): void;
};
function sdk() {
  return (window as Window & { FB?: FB }).FB;
}
const steps = ["Account", "Templates", "Send test", "Receipt"];
export default function Studio({
  app,
  config,
  test,
  sender,
  initial,
  time,
}: {
  app: string;
  config: string;
  test: string;
  sender: string;
  initial: string;
  time: number;
}) {
  const [step, go] = useState(initial === "ready" ? 0 : 3),
    [loaded, ready] = useState(false),
    [linked, link] = useState(false),
    [count, setCount] = useState(0),
    [yes, confirm] = useState(false),
    [message, note] = useState(""),
    [busy, run] = useState(""),
    [result, show] = useState({ state: initial, time });
  const auth = useRef(""),
    lock = useRef(false);
  useEffect(() => {
    if (initial !== "ready") return;
    const tag = document.createElement("script");
    function init() {
      const fb = sdk();
      if (!fb) return;
      fb.init({ appId: app, version: "v27.0", cookie: false, xfbml: false });
      ready(true);
    }
    if (sdk()) init();
    else {
      tag.src = "https://connect.facebook.net/en_US/sdk.js";
      tag.async = true;
      tag.crossOrigin = "anonymous";
      tag.onload = init;
      tag.onerror = () =>
        note("Meta login unavailable. Check the connection and reload.");
      document.head.appendChild(tag);
    }
    const erase = () => {
      auth.current = "";
    };
    window.addEventListener("pagehide", erase);
    return () => {
      erase();
      window.removeEventListener("pagehide", erase);
      tag.remove();
    };
  }, [app, initial]);
  function finish() {
    lock.current = false;
    run("");
  }
  function login() {
    const fb = sdk();
    if (!fb || lock.current) return;
    lock.current = true;
    run("Waiting for Facebook…");
    note("");
    const fail = () => {
      note("Sign-in did not complete. Check access to the test account.");
      finish();
    };
    try {
      fb.login(
        (r) => {
          const a = r.authResponse;
          const v = a?.accessToken || a?.code;
          if (!v) {
            fail();
            return;
          }
          run("Verifying sign-in…");
          loginForTest(test, v, a?.accessToken ? "token" : "code")
            .then((k) => {
              if (!k) {
                fail();
                return;
              }
              auth.current = k;
              link(true);
              finish();
            })
            .catch(fail);
        },
        // This configuration is for an existing test account with user login.
        // Let the JS SDK use its default user response. Embedded Signup is separate.
        { config_id: config },
      );
    } catch {
      fail();
    }
  }
  async function act(kind: "sync" | "send" | "refresh") {
    if (lock.current) return;
    lock.current = true;
    note("");
    try {
      if (kind === "sync") {
        run("Checking Meta…");
        const data = await recordingCatalog(test, auth.current);
        if (!data) {
          link(false);
          auth.current = "";
          note(
            "Unable to confirm the test sender and template. Check the selected account.",
          );
          return;
        }
        setCount(data.count);
        go(1);
        return;
      }
      if (kind === "send") {
        if (!yes || !auth.current || step !== 2) return;
        run("Sending once…");
        const outcome = await testSend(test, auth.current, true, true);
        auth.current = "";
        go(3);
        if (outcome === "blocked")
          note("No new send authorized. Verify the existing receipt first.");
      }
      run("Checking receipt…");
      const status = await recordingStatus(test);
      if (!status) throw Error();
      show(status);
    } catch {
      if (kind === "send") {
        auth.current = "";
        go(3);
      }
      note(
        "Could not confirm the result. Check the receipt before taking any action.",
      );
    } finally {
      finish();
    }
  }
  return (
    <Frame role="Workspace owner">
      <div className="grid gap-4 md:grid-cols-[1fr_2.2fr]">
        <aside className={panel + " self-start"}>
          <div>
            <p className={label}>Meta test sender</p>
            <p className="text-lg font-semibold">{sender}</p>
          </div>
          <ol className="grid grid-cols-2 md:grid-cols-1 gap-1">
            {steps.map((s, i) => (
              <li
                key={s}
                className={
                  "px-3 py-2 rounded-lg text-sm " +
                  (i === step
                    ? "bg-cyan-300/15 text-cyan-200 font-semibold"
                    : "text-slate-300")
                }
              >
                0{i + 1}　{s}
              </li>
            ))}
          </ol>
        </aside>
        <section className={panel + " self-start"}>
          {step === 0 && (
            <>
              <h2 className={title}>
                {linked ? "Account and templates" : "Connect the test account"}
              </h2>
              <p className={muted}>
                {linked
                  ? "Check the test sender and retrieve its approved WhatsApp templates."
                  : "Select only the designated Meta test account. Existing workspace numbers and providers will stay connected."}
              </p>
              {linked ? (
                <button
                  disabled={!!busy}
                  className={primary}
                  onClick={() => act("sync")}
                >
                  {busy || "Sync templates from Meta"}
                </button>
              ) : (
                <button
                  disabled={!loaded || !!busy}
                  className="bg-blue-600 font-semibold px-5 py-3 rounded-xl hover:bg-blue-500 disabled:opacity-60"
                  onClick={login}
                >
                  {busy ||
                    (loaded
                      ? "Continue with Facebook"
                      : "Preparing Facebook login…")}
                </button>
              )}
              {linked && <p className={label}>Meta authorization received</p>}
              {!linked && message && !busy && (
                <details className={muted}>
                  <summary>
                    Owner recovery with a temporary Meta test token
                  </summary>
                  <form
                    autoComplete="off"
                    className="mt-3 space-y-3"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (lock.current) return;
                      const value = String(
                        new FormData(e.currentTarget).get("temporary") || "",
                      ).trim();
                      e.currentTarget.reset();
                      lock.current = true;
                      run("Checking test access…");
                      try {
                        const k = await loginForTest(test, value, "token");
                        if (!k) throw Error();
                        auth.current = k;
                        link(true);
                        note("");
                      } catch {
                        note("Unable to verify temporary access.");
                      } finally {
                        finish();
                      }
                    }}
                  >
                    <label>
                      Temporary Meta test token
                      <input
                        autoComplete="off"
                        name="temporary"
                        type="password"
                        required
                        minLength={40}
                        maxLength={4096}
                        className="w-full p-2 bg-slate-950 rounded-lg"
                      />
                    </label>
                    <p>
                      Use only this test account. No credential is saved in the
                      CRM.
                    </p>
                    <button className={primary}>Check test access</button>
                  </form>
                </details>
              )}
            </>
          )}
          {step === 1 && (
            <>
              <h2 className={title}>Message templates</h2>
              <p className={label}>Test sender verified · WhatsApp Cloud API</p>
              <Template count={count} />
              <button className={primary} onClick={() => go(2)}>
                Use hello_world
              </button>
            </>
          )}
          {step === 2 && (
            <>
              <h2 className={title}>Send a WhatsApp template</h2>
              <p className={muted}>To · Verified test recipient in India</p>
              <Template />
              <label className="flex items-center gap-2 text-sm">
                <input
                  className="accent-cyan-300"
                  type="checkbox"
                  checked={yes}
                  disabled={!!busy}
                  onChange={(e) => confirm(e.target.checked)}
                />
                The test recipient agreed to one Hello World message.
              </label>
              <button
                disabled={!yes || !!busy}
                className={primary}
                onClick={() => act("send")}
              >
                {busy || "Send one test message"}
              </button>
            </>
          )}
          {step === 3 && (
            <>
              <h2 className={title}>Message receipt</h2>
              <Receipt state={result.state} time={result.time} />
              <button
                disabled={!!busy}
                className={primary}
                onClick={() => act("refresh")}
              >
                {busy || "Refresh receipt"}
              </button>
            </>
          )}
          {message && (
            <p role="alert" className="text-amber-200">
              {message}
            </p>
          )}
        </section>
      </div>
    </Frame>
  );
}
