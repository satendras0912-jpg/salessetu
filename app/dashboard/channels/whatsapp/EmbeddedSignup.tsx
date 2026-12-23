"use client";
import { useEffect, useRef, useState } from "react";
import { openSignup, finishSignup } from "./signup-actions";
import { signupEvent, type Assets } from "@/lib/engagement/embedded-events";
type SDK = {
  init(o: {
    appId: string;
    version: string;
    xfbml: boolean;
    cookie: boolean;
  }): void;
  login(
    cb: (r: { authResponse?: { code?: string } }) => void,
    opts: object,
  ): void;
};
type Session = NonNullable<Awaited<ReturnType<typeof openSignup>>>;
type Run = { session: Session; code?: string; assets?: Assets; timer?: number };
const copy = {
  idle: "Only connect a new, unused number. Existing providers and number transfers are not supported.",
  loading: "Preparing secure signup…",
  ready:
    "Select only the approved new number. Complete verification in Meta and click Finish.",
  waiting:
    "Finish in Meta. If you close the window, cancel here to start again.",
  connecting:
    "Confirming the business number with Meta. Please keep this page open.",
  cancelled: "Setup cancelled. Your SalesSetu connection has not changed.",
  expired: "Session expired. Start again to verify your workspace.",
  invalid:
    "This workspace or signup is unavailable. Refresh and check the selected account.",
  failed:
    "SalesSetu could not confirm a single new, verified number. Check the number and any existing provider with the workspace owner.",
  review:
    "Connection needs review. Do not repeat registration. Ask support to reconcile the Meta result.",
  connected:
    "Connected. Sending stays paused. Open Templates to sync approved messages.",
};
type Status = keyof typeof copy;
function sdk() {
  return (window as Window & { FB?: SDK }).FB;
}
async function loadSDK() {
  if (!sdk())
    await new Promise<void>((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = "https://connect.facebook.net/en_US/sdk.js";
      tag.crossOrigin = "anonymous";
      tag.async = true;
      const timeout = window.setTimeout(() => {
        tag.remove();
        reject();
      }, 15000);
      tag.onload = () => {
        clearTimeout(timeout);
        resolve();
      };
      tag.onerror = () => {
        clearTimeout(timeout);
        tag.remove();
        reject();
      };
      document.head.appendChild(tag);
    });
  const fb = sdk();
  if (!fb) throw Error();
  return fb;
}
export default function EmbeddedSignup({
  org,
  number,
}: {
  org: string;
  number: string;
}) {
  const [status, set] = useState<Status>("idle");
  const complete = useRef<(r: Run) => void>(() => {});
  const session = useRef<Session | null>(null),
    pending = useRef<Run | null>(null),
    pin = useRef<HTMLInputElement>(null);
  const button =
    "rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-500";
  function clear() {
    window.clearTimeout(pending.current?.timer);
    pending.current = null;
    if (pin.current) pin.current.value = "";
  }
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const run = pending.current;
      if (!run || !e.source) return;
      const result = signupEvent(e.origin, e.data);
      if (!result) return;
      if (typeof result === "string") {
        clear();
        set(result === "cancel" ? "cancelled" : "invalid");
        return;
      }
      if (
        run.assets &&
        (run.assets.phone_number_id !== result.phone_number_id ||
          run.assets.waba_id !== result.waba_id)
      ) {
        clear();
        set("invalid");
        return;
      }
      run.assets = result;
      submit(run);
    }
    function submit(run: Run) {
      if (pending.current !== run || !run.code || !run.assets || !pin.current)
        return;
      const secret = pin.current.value;
      clear();
      set("connecting");
      finishSignup(
        org,
        run.session.ticket,
        run.session.number,
        run.assets,
        run.code,
        secret,
      )
        .then(set)
        .catch(() => set("review"));
    }
    complete.current = submit;
    window.addEventListener("message", onMessage);

    return () => {
      window.removeEventListener("message", onMessage);
      complete.current = () => {};
      clear();
    };
  }, [org]);
  async function prepare() {
    set("loading");
    try {
      const s = await openSignup(org);
      if (!s || s.number !== number) throw Error();
      const fb = await loadSDK();
      fb.init({
        appId: s.app,
        version: s.version,
        xfbml: false,
        cookie: false,
      });
      session.current = s;
      set("ready");
    } catch {
      set("invalid");
    }
  }
  function launch() {
    const s = session.current,
      fb = sdk();
    if (!s || !fb || pending.current) return;
    const run: Run = { session: s };
    pending.current = run;
    set("waiting");
    run.timer = window.setTimeout(
      () => {
        if (pending.current === run) {
          clear();
          set("expired");
        }
      },
      15 * 60 * 1000,
    );
    try {
      fb.login(
        (r) => {
          if (pending.current !== run) return;
          const code = r?.authResponse?.code;
          if (!code) {
            clear();
            set("cancelled");
            return;
          }
          run.code = code;
          complete.current(run);
        },
        {
          config_id: s.config,
          response_type: "code",
          override_default_response_type: true,
          extras: { setup: {} },
        },
      );
    } catch {
      clear();
      set("invalid");
    }
  }
  return (
    <section className="space-y-3 rounded-xl border border-slate-600 p-4">
      <h3 className="font-semibold">Connect with Meta</h3>
      <p>Approved number · {number}</p>
      <p role="status" className="text-sm text-slate-300">
        {copy[status]}
      </p>
      {["idle", "invalid", "expired", "cancelled", "failed"].includes(
        status,
      ) && (
        <button type="button" className={button} onClick={prepare}>
          Prepare WhatsApp signup
        </button>
      )}
      {(status === "ready" || status === "waiting") && (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            launch();
          }}
          className="space-y-3"
        >
          <label className="block text-sm">
            Set a new six-digit WhatsApp two-step PIN
            <input
              className="block w-full rounded-lg bg-slate-950 p-3"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={6}
              pattern="[0-9]{6}"
              required
              ref={pin}
              readOnly={status === "waiting"}
            />
          </label>
          <p className="text-xs text-slate-300">
            Keep this PIN safe. It is used once for registration and is not
            saved by SalesSetu. Never enter a verification code here.
          </p>
          <label className="block text-sm">
            <input type="checkbox" required disabled={status === "waiting"} /> I
            own this unused number and authorize registration and webhook
            subscription after I finish in Meta.
          </label>
          {status === "ready" && (
            <button className={button}>Continue with Facebook</button>
          )}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => {
              clear();
              set("cancelled");
            }}
          >
            Cancel setup
          </button>
        </form>
      )}
    </section>
  );
}
