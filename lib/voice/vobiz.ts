import "server-only";
import { createCipheriv, randomBytes } from "node:crypto";
type Parent = { id: string; token: string; key: Buffer };
export function parentConfig(): Parent | null {
  const id = process.env.VOBIZ_AUTH_ID?.trim() ?? "",
    token = process.env.VOBIZ_AUTH_TOKEN?.trim(),
    hex = process.env.VOICE_ENCRYPTION_KEY ?? "";
  if (
    !/^MA_[A-Za-z0-9_-]{4,96}$/.test(id) ||
    !token ||
    !/^[\da-f]{64}$/i.test(hex)
  )
    return null;
  return { id, token, key: Buffer.from(hex, "hex") };
}
const subPattern = /^SA_[A-Za-z0-9_-]{4,96}$/;
function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new Error("Provider verification required");
}
async function request(
  parent: Parent,
  path: string,
  body?: Record<string, unknown>,
) {
  const r = await fetch("https://api.vobiz.ai/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "X-Auth-ID": parent.id,
      "X-Auth-Token": parent.token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(9000),
    cache: "no-store",
    redirect: "error",
  });
  requireMatch(r.ok);
  return r.json();
}
export async function provision(
  p: Parent,
  org: string,
  name: string,
  email: string,
  entity: string,
) {
  const data = await request(p, "accounts/" + p.id + "/sub-accounts/", {
    name,
    email,
    business_type: entity,
    kyc_mode: "customer_use",
  });
  const sub = data.sub_account,
    creds = data.auth_credentials;
  requireMatch(
    sub?.parent_auth_id === p.id &&
      typeof sub.auth_id === "string" &&
      subPattern.test(sub.auth_id) &&
      sub.auth_id === creds?.auth_id &&
      typeof creds?.auth_token === "string" &&
      creds.auth_token.length > 0,
  );
  const nonce = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", p.key, nonce);
  cipher.setAAD(Buffer.from([org, p.id, sub.auth_id].join(":")));
  const bytes = Buffer.concat([
    nonce,
    cipher.update(creds.auth_token, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {
    sub_auth_id: String(sub.auth_id),
    parent_auth_id: p.id,
    sealed_token: "v1." + bytes.toString("base64"),
  };
}
export async function hostedKyc(p: Parent, id: string) {
  requireMatch(subPattern.test(id));
  const r = await request(p, "sub-accounts/" + id + "/kyc-sessions", {
    account_auth_id: id,
    flow_type: "redirect",
    expires_in_days: 1,
    redirect_url: "https://www.salessetu.in/dashboard/channels?returned=1",
  });
  requireMatch(
    r.account_auth_id === id &&
      r.status === "link_ready" &&
      Date.parse(r.expires_at) > Date.now(),
  );
  const u = new URL(r.widget_url);
  requireMatch(
    u.origin === "https://kyc.vobiz.ai" &&
      u.pathname === "/verify" &&
      u.searchParams.get("token") &&
      !u.username &&
      !u.password,
  );
  return u.href;
}
const legal = (s: string) =>
  s
    .toLowerCase()
    .replace(/\bpvt\b/g, "private")
    .replace(/\bltd\b/g, "limited")
    .replace(/[^a-z0-9]/g, "");
export async function checkAccount(
  p: Parent,
  id: string,
  entity: string,
  name: string,
) {
  requireMatch(subPattern.test(id));
  const [a, k] = await Promise.all([
    request(p, "accounts/" + p.id + "/sub-accounts/" + id),
    request(p, "sub-accounts/" + id + "/kyc/status"),
  ]);
  requireMatch(
    a.auth_id === id &&
      a.parent_auth_id === p.id &&
      a.kyc_mode === "customer_use" &&
      k.auth_id === id &&
      k.business_type === entity,
  );
  const state = String(k.kyc_status);
  requireMatch(["pending", "partial", "failed", "verified"].includes(state));
  const match =
    !!legal(name) &&
    [k.pan_verified_name, k.gst_verified_name, k.cin_verified_name].some(
      (n) => typeof n === "string" && legal(n) === legal(name),
    );
  const allowed =
    state === "verified" &&
    a.enabled === true &&
    a.kyc_calls_blocked === false &&
    k.india_kyc_status === "verified" &&
    k.name_match !== false &&
    match;
  return {
    kyc_state: state === "verified" && !allowed ? "review" : state,
    calls_blocked: !allowed,
  };
}
export async function checkLine(
  p: Parent,
  route: { sub: string; from: string; agent: string; token: string },
) {
  requireMatch(
    subPattern.test(route.sub) && /^\+91[1-9]\d{9}$/.test(route.from),
  );
  const owned = await request(
    p,
    "Account/" + p.id + "/numbers?search=" + encodeURIComponent(route.from),
  );
  requireMatch(
    Array.isArray(owned.items) &&
      owned.items.some(
        (n: Record<string, unknown>) =>
          n.account_id === route.sub &&
          n.e164 === route.from &&
          n.status === "active" &&
          n.country === "IN" &&
          n.voice_enabled === true &&
          n.is_trial_number === false,
      ),
  );
  const r = await fetch("https://api.bolna.ai/phone-numbers/all", {
    headers: { Authorization: "Bearer " + route.token },
    signal: AbortSignal.timeout(9000),
    cache: "no-store",
    redirect: "error",
  });
  requireMatch(r.ok);
  const numbers = await r.json();
  requireMatch(
    Array.isArray(numbers) &&
      numbers.some(
        (n) =>
          n.phone_number === route.from &&
          n.agent_id === route.agent &&
          n.telephony_provider?.toLowerCase() === "vobiz",
      ),
  );
}
