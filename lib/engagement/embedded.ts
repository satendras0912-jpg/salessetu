import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { whatsappRoutes, type WhatsAppRoute } from "./whatsapp";
import { validAssets, type Assets } from "./embedded-events";

const version = "v27.0";
export function platform() {
  const e = process.env,
    app = e.WA_PLATFORM_APP_ID,
    secret = e.WA_PLATFORM_APP_SECRET,
    verify = e.WA_PLATFORM_VERIFY_TOKEN,
    key = e.WA_PLATFORM_TOKEN_KEY;
  if (
    !app ||
    !/^\d{4,32}$/.test(app) ||
    !secret ||
    secret.length < 24 ||
    !verify ||
    verify.length < 32 ||
    secret === verify ||
    !key ||
    !/^[a-f\d]{64}$/i.test(key) ||
    key === secret ||
    key === verify
  )
    return null;
  return { app, secret, verify, key, version };
}
// The signup switch does not turn off receipt handling for connected accounts.
export function rollout(org: string) {
  const cfg = platform(),
    e = process.env,
    config = e.WA_EMBEDDED_CONFIG_ID;
  if (
    !cfg ||
    !config ||
    !/^\d{4,32}$/.test(config) ||
    e.WA_EMBEDDED_ENABLED !== "true"
  )
    return null;
  try {
    const allow = JSON.parse(e.WA_EMBEDDED_TARGETS || "{}"),
      number = allow[org];
    if (
      typeof number !== "string" ||
      !/^\+[1-9]\d{7,14}$/.test(number) ||
      Object.values(allow).filter((x) => x === number).length !== 1
    )
      return null;
    if (
      whatsappRoutes().some(
        (r) => r.org === org || r.number === number || r.secret === cfg.secret,
      )
    )
      return null;
    return { ...cfg, config, number };
  } catch {
    return null;
  }
}
export type Binding = {
  organization_id: string;
  app_id: string;
  waba_id: string;
  sender_id: string;
  display_number: string;
};
function aad(row: Binding) {
  return Buffer.from(
    JSON.stringify([
      row.organization_id,
      row.app_id,
      row.waba_id,
      row.sender_id,
      row.display_number,
    ]),
  );
}
export function seal(row: Binding, value: string, key: string) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  c.setAAD(aad(row));
  const payload = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), payload]).toString("base64");
}
export function unseal(row: Binding, box: string, key: string) {
  const b = Buffer.from(box, "base64"),
    d = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(key, "hex"),
      b.subarray(0, 12),
    );
  d.setAAD(aad(row));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
export async function tenantRoute(org: string): Promise<WhatsAppRoute | null> {
  const manual = whatsappRoutes().find((r) => r.org === org);
  if (manual) return manual;
  const cfg = platform();
  if (!cfg) return null;
  const { data, error } = await createAdminClient()
    .from("wa_platform_connections")
    .select(
      "organization_id,app_id,waba_id,sender_id,display_number,sealed_token,token_expires_at",
    )
    .eq("organization_id", org)
    .eq("app_id", cfg.app)
    .not("connected_at", "is", null)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw Error("Connection unavailable");
  if (!data) return null;
  const expired =
    data.token_expires_at &&
    Date.parse(data.token_expires_at) <= Date.now() + 60000;
  return {
    org,
    waba: data.waba_id,
    sender: data.sender_id,
    number: data.display_number,
    sandbox: false,
    secret: cfg.secret,
    verify: cfg.verify,
    version,
    token: expired ? undefined : unseal(data, data.sealed_token, cfg.key),
    enabled: process.env.WA_EMBEDDED_SEND_ENABLED === "true",
  };
}
async function graph(
  path: string,
  token?: string,
  payload?: Record<string, string>,
) {
  const res = await fetch(
    "https://graph.facebook.com/" + version + "/" + path,
    {
      method: payload ? "POST" : "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    },
  );
  if (!res.ok) throw Error("Meta unavailable");
  const data = await res.json();
  if (!data || data.error) throw Error("Meta rejected request");
  return data;
}
export type Scope = { org: string; actor: string; app: string; ticket: string };
export type Step = (
  scope: Scope,
  action: string,
  extra?: Record<string, string | null>,
) => Promise<boolean>;
export const advance: Step = async (scope, action_name, extra = {}) => {
  const { data, error } = await createAdminClient().rpc("wa_signup_step", {
    ...scope,
    action_name,
    ...extra,
  });
  return !error && data === true;
};
export async function connect(
  scope: Scope,
  assets: Assets,
  code: string,
  pin: string,
  step: Step = advance,
) {
  const cfg = rollout(scope.org);
  if (
    !cfg ||
    scope.app !== cfg.app ||
    !validAssets(assets) ||
    typeof code !== "string" ||
    code.length < 10 ||
    code.length > 4096 ||
    typeof pin !== "string" ||
    !/^\d{6}$/.test(pin)
  )
    return "invalid";
  const account = assets.waba_id,
    sender = assets.phone_number_id,
    phone = cfg.number;
  if (whatsappRoutes().some((r) => r.waba === account || r.sender === sender))
    return "invalid";
  if (!(await step(scope, "claim"))) return "expired";
  let reserved = false;
  try {
    const params = new URLSearchParams({
      client_id: cfg.app,
      client_secret: cfg.secret,
      code,
    });
    const auth = await graph("oauth/access_token?" + params);
    const token = auth.access_token;
    if (
      typeof token !== "string" ||
      token.length < 32 ||
      token.length > 8000 ||
      /\s/.test(token)
    )
      throw Error();
    // Bound the configured 60-day lifetime even if Meta omits expires_in.
    const lifetime = Math.min(
      60 * 86400,
      Number(auth.expires_in ?? 60 * 86400),
    );
    if (!Number.isFinite(lifetime) || lifetime < 600) throw Error();
    const valid_until = new Date(Date.now() + lifetime * 1000).toISOString();
    // No existing, shared, connected or migrated number. Scope must resolve to one new phone.
    const phones = await graph(
      account +
        "/phone_numbers?fields=id,display_phone_number,status,code_verification_status&limit=2",
      token,
    );
    const p = phones.data?.[0];
    if (
      !Array.isArray(phones.data) ||
      phones.data.length !== 1 ||
      phones.paging?.next ||
      p?.id !== sender ||
      "+" + String(p.display_phone_number).replace(/\D/g, "") !== phone ||
      p.status !== "PENDING" ||
      p.code_verification_status !== "VERIFIED"
    )
      throw Error();
    const subscriptions = await graph(account + "/subscribed_apps", token);
    if (
      !Array.isArray(subscriptions.data) ||
      subscriptions.data.length ||
      subscriptions.paging?.next
    )
      throw Error();
    const sealed = seal(
      {
        organization_id: scope.org,
        app_id: scope.app,
        waba_id: account,
        sender_id: sender,
        display_number: phone,
      },
      token,
      cfg.key,
    );
    const binding = { account, sender, phone };
    if (!(await step(scope, "reserve", { ...binding, sealed, valid_until })))
      throw Error();
    reserved = true;
    if ((await graph(account + "/subscribed_apps", token, {})).success !== true)
      throw Error();
    if (
      (
        await graph(sender + "/register", token, {
          messaging_product: "whatsapp",
          pin,
        })
      ).success !== true
    )
      throw Error();
    if (!(await step(scope, "finish", binding))) throw Error();
    return "connected";
  } catch {
    await step(scope, reserved ? "review" : "cancel").catch(() => false);
    return reserved ? "review" : "failed";
  }
}
