import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { indianMobile } from "./phone";

export type WhatsAppRoute = {
  org: string;
  sender: string;
  waba: string;
  secret: string;
  verify: string;
  version: string;
  token?: string;
  target?: string;
  sandbox: boolean;
  enabled: boolean;
  number?: string;
};
export type ApprovedTemplate = { name: string; language: string; body: string };
const digits = (v: unknown) => typeof v === "string" && /^\d{1,32}$/.test(v);
const string = (v: unknown, size: number) =>
  typeof v === "string" && v.trim().length >= size;
export const validName = (v: string) => /^[a-z0-9_]{1,128}$/.test(v);
export const validLanguage = (v: string) => /^[a-z]{2,3}(_[A-Z]{2})?$/.test(v);

// The original sandbox keeps its exact signing material. It never supplies defaults to another tenant.
export function whatsappRoutes(): WhatsAppRoute[] {
  const env = process.env;
  const routes: WhatsAppRoute[] = [];
  if (
    env.ENGAGEMENT_ORG_ID &&
    env.WA_PHONE_NUMBER_ID &&
    env.WA_BUSINESS_ACCOUNT_ID &&
    env.WA_APP_SECRET &&
    env.WA_VERIFY_TOKEN
  ) {
    routes.push({
      org: env.ENGAGEMENT_ORG_ID,
      sender: env.WA_PHONE_NUMBER_ID,
      waba: env.WA_BUSINESS_ACCOUNT_ID,
      secret: env.WA_APP_SECRET,
      verify: env.WA_VERIFY_TOKEN,
      token: env.WA_ACCESS_TOKEN?.trim(),
      version: env.WA_GRAPH_VERSION ?? "",
      target: env.WA_TEST_RECIPIENT,
      enabled: env.WA_PILOT_ENABLED === "true",
      sandbox: true,
    });
  }
  if (env.WA_TENANTS_JSON) {
    const values = JSON.parse(env.WA_TENANTS_JSON);
    if (!values || typeof values !== "object" || Array.isArray(values))
      throw Error("Invalid channel directory");
    for (const [org, v] of Object.entries(values)) {
      if (
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(org) ||
        !v ||
        typeof v !== "object" ||
        Array.isArray(v)
      )
        throw Error("Invalid workspace");
      const r = v as WhatsAppRoute;
      if (typeof r.number !== "string" || !/^\+[1-9]\d{7,14}$/.test(r.number))
        throw Error("Missing business number");
      routes.push({ ...r, org });
    }
  }
  const orgs = new Set(),
    accounts = new Set(),
    senders = new Set(),
    phones = new Set();
  for (const r of routes) {
    if (
      !r.org ||
      !digits(r.sender) ||
      !digits(r.waba) ||
      !string(r.secret, 16) ||
      !string(r.verify, 32) ||
      r.secret === r.verify ||
      typeof r.enabled !== "boolean" ||
      typeof r.sandbox !== "boolean" ||
      typeof r.version !== "string" ||
      !/^v\d{2}\.\d+$/.test(r.version) ||
      (r.token !== undefined && !string(r.token, 1)) ||
      (r.target !== undefined &&
        (!r.target ||
          indianMobile(r.target) !== r.target ||
          r.target === r.number)) ||
      orgs.has(r.org) ||
      accounts.has(r.waba) ||
      senders.has(r.sender) ||
      (r.number && phones.has(r.number))
    )
      throw Error("Invalid or conflicting WhatsApp channel");
    orgs.add(r.org);
    accounts.add(r.waba);
    senders.add(r.sender);
    if (r.number) phones.add(r.number);
  }
  return routes;
}
export function workspaceRoute(org: string) {
  try {
    return whatsappRoutes().find((r) => r.org === org) ?? null;
  } catch {
    return null;
  }
}
export function whatsappConfig(
  org: string,
  r: WhatsAppRoute | null = workspaceRoute(org),
) {
  if (
    !r?.token ||
    r.org !== org ||
    !r.enabled ||
    (r.sandbox
      ? !r.target || process.env.WA_PILOT_ENABLED !== "true"
      : process.env.WA_LIVE_ENABLED !== "true")
  )
    return null;
  return { ...r, token: r.token };
}
export function canSendTo(
  org: string,
  phone: string | null,
  route: WhatsAppRoute | null = workspaceRoute(org),
) {
  const r = whatsappConfig(org, route);
  return !!(
    r &&
    phone &&
    phone === indianMobile(phone) &&
    r.number !== phone &&
    (!r.sandbox || r.target === phone)
  );
}

export async function sendFollowup(
  org: string,
  number: string,
  requestId: string,
  template: ApprovedTemplate,
  route: WhatsAppRoute | null = workspaceRoute(org),
) {
  const c = whatsappConfig(org, route);
  if (
    !c ||
    !canSendTo(org, number, route) ||
    !template ||
    !validName(template.name) ||
    !validLanguage(template.language)
  )
    throw Error("Follow-up unavailable.");
  return postTemplate(c, number, requestId, template);
}

// Credentials stay in the current server action. Verify the actual Meta assets
// before consuming the one-time authorization. Never accept a browser destination.
export async function testSandbox(
  org: string,
  display: string,
  credential: string,
  permit: string,
  reserve: () => Promise<string | null>,
) {
  const r = workspaceRoute(org);
  if (
    !r?.sandbox ||
    r.enabled ||
    (r.number && r.number !== display) ||
    !/^[A-Za-z0-9_.~-]{40,4096}$/.test(credential)
  )
    return "access";
  const route = { ...r, token: credential };
  try {
    await verifyNumber(route, display);
  } catch {
    return "access";
  }
  const templates = await fetchTemplates(route, "hello_world").catch(() => []);
  const template = templates.find(
    (t) =>
      t.state === "approved" &&
      t.name === "hello_world" &&
      t.language === "en_US",
  );
  if (!template) return "unverified";
  const number = await reserve();
  if (
    !number ||
    number === display ||
    number !== indianMobile(number) ||
    (r.target && r.target !== number)
  )
    return "blocked";
  const id = await postTemplate(route, number, permit, template);
  return { id, number };
}

async function postTemplate(
  c: WhatsAppRoute & { token: string },
  number: string,
  requestId: string,
  template: ApprovedTemplate,
) {
  const response = await fetch(
    `https://graph.facebook.com/${c.version}/${c.sender}/messages`,
    {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: "Bearer " + c.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: number.slice(1),
        type: "template",
        template: {
          name: template.name,
          language: { code: template.language },
        },
        biz_opaque_callback_data: requestId,
      }),
    },
  );
  if (!response.ok) throw Error("Message needs review.");
  const result = await response.json(),
    id = result.messages?.[0]?.id;
  if (typeof id !== "string" || !id.startsWith("wamid.") || result.error)
    throw Error("Missing receipt.");
  return id;
}
export function sameSecret(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}
export function verifyMeta(raw: string, header: string | null, secret: string) {
  if (!header || !secret) return false;
  return sameSecret(
    "sha256=" + createHmac("sha256", secret).update(raw).digest("hex"),
    header,
  );
}

type Change = {
  field: string;
  value: {
    metadata?: { phone_number_id?: string };
    statuses?: {
      id: string;
      status: string;
      recipient_id: string;
      biz_opaque_callback_data?: string;
    }[];
    messages?: {
      id: string;
      from: string;
      text?: { body: string };
      button?: { text: string; payload: string };
      interactive?: { button_reply?: { title: string; id: string } };
    }[];
  };
};
export function metaEvents(raw: string, waba: string, sender: string) {
  const payload = JSON.parse(raw) as {
    object: string;
    entry?: { id: string; changes: Change[] }[];
  };
  const events: {
    id: string;
    phone: string;
    state: string;
    body?: string;
    requestId?: string;
  }[] = [];
  if (payload?.object !== "whatsapp_business_account") return events;
  for (const entry of payload.entry ?? []) {
    if (entry.id !== waba) continue;
    for (const { value, field } of entry.changes) {
      if (field !== "messages" || value.metadata?.phone_number_id !== sender)
        continue;
      for (const s of value.statuses ?? []) {
        const phone = indianMobile(s.recipient_id);
        if (
          phone &&
          s.id &&
          ["sent", "delivered", "read", "failed"].includes(s.status)
        )
          events.push({
            id: s.id,
            phone,
            state: s.status,
            requestId: s.biz_opaque_callback_data,
          });
      }
      for (const m of value.messages ?? []) {
        const phone = indianMobile(m.from);
        if (!phone || !m.id) continue;
        const button = m.interactive?.button_reply;
        const text = (
          m.text?.body ||
          m.button?.text ||
          button?.title ||
          "[Review in WhatsApp]"
        ).trim();
        const stop = [text, button?.id, m.button?.payload].some(
          (value) =>
            value &&
            /(?:\b(?:stop|unsubscribe|opt[ _-]?out|cancel|do not (?:message|contact)|band karo|mat bhejo)\b|बंद|मत भेज|रोकें)/iu.test(
              value,
            ),
        );
        events.push({
          id: m.id,
          phone,
          state: stop ? "stop" : "reply",
          body: text.slice(0, 1000),
        });
      }
    }
  }
  return events;
}

// Filter by signature first. One Meta app can deliver a batch for several independent WABAs.
export function verifiedEvents(
  raw: string,
  signature: string | null,
  routes = whatsappRoutes(),
) {
  const signed = routes.filter((r) => verifyMeta(raw, signature, r.secret));
  if (!signed.length) return null;
  const payload = JSON.parse(raw);
  if (
    payload?.object !== "whatsapp_business_account" ||
    !Array.isArray(payload.entry)
  )
    return [];
  const byAccount = new Map(signed.map((r) => [r.waba, r]));
  return payload.entry.flatMap((entry: { id: string; changes: Change[] }) => {
    const route = byAccount.get(entry.id);
    if (!route) return [];
    const { org, waba, sender } = route;
    return metaEvents(
      JSON.stringify({ object: payload.object, entry: [entry] }),
      waba,
      sender,
    ).map((e) => ({
      org,
      account: waba,
      sender,
      dest: e.phone,
      event_id: e.id,
      event_state: e.state,
      content: e.body ?? null,
      correlation: e.requestId ?? null,
    }));
  });
}

async function graph(
  route: WhatsAppRoute,
  path: string,
  params: Record<string, string>,
) {
  if (!route.token) throw Error("Missing access");
  const url = new URL(
    "https://graph.facebook.com/" + route.version + "/" + path,
  );
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url.href, {
    headers: { Authorization: "Bearer " + route.token },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw Error("Meta unavailable");
  const data = await response.json();
  if (data.error) throw Error("Meta verification failed");
  return data;
}
async function list(
  route: WhatsAppRoute,
  edge: string,
  fields: string,
  filter: Record<string, string> = {},
) {
  const items: Record<string, unknown>[] = [];
  let after = "";
  for (let page = 0; page < 20; page++) {
    const data = await graph(route, route.waba + "/" + edge, {
      fields,
      limit: "100",
      ...filter,
      ...(after ? { after } : {}),
    });
    if (!Array.isArray(data.data)) throw Error("Missing data");
    items.push(...data.data);
    if (!data.paging?.next) return items;
    const next = data.paging.cursors?.after;
    if (!string(next, 1) || next === after) throw Error("Incomplete list");
    after = next;
  }
  throw Error("Incomplete list");
}
export async function verifyNumber(route: WhatsAppRoute, number: string) {
  const phones = await list(route, "phone_numbers", "id,display_phone_number");
  if (
    !phones.some(
      (p) =>
        p.id === route.sender &&
        typeof p.display_phone_number === "string" &&
        "+" + p.display_phone_number.replace(/\D/g, "") === number,
    )
  )
    throw Error("Check business number");
}
export async function fetchTemplates(route: WhatsAppRoute, name?: string) {
  const rows = await list(
    route,
    "message_templates",
    "name,language,status,components",
    name ? { name } : {},
  );
  return rows.map((t) => {
    if (
      typeof t.name !== "string" ||
      !validName(t.name) ||
      typeof t.language !== "string" ||
      !validLanguage(t.language)
    )
      throw Error("Invalid template");
    const parts = Array.isArray(t.components) ? t.components : [];
    const text = parts.find((p) => p?.type === "BODY")?.text;
    const body =
      typeof text === "string" && text.trim()
        ? parts
            .filter(
              (p) =>
                ["HEADER", "BODY", "FOOTER"].includes(p?.type) &&
                typeof p.text === "string",
            )
            .map((p) => p.text.trim())
            .join("\n")
            .trim()
        : "";
    const supported =
      !!body &&
      !body.includes("{{") &&
      parts.filter((p) => p?.type === "BODY").length === 1 &&
      parts.every(
        (p) =>
          p?.type === "BODY" ||
          p?.type === "FOOTER" ||
          (p?.type === "HEADER" &&
            p.format === "TEXT" &&
            typeof p.text === "string" &&
            !p.text.includes("{{")),
      );
    const state =
      t.status === "APPROVED"
        ? supported
          ? "approved"
          : "unsupported"
        : t.status === "PENDING"
          ? "pending"
          : t.status === "REJECTED"
            ? "rejected"
            : "unavailable";
    return {
      name: t.name,
      language: t.language,
      body: body || "Review in WhatsApp Manager",
      state,
    };
  });
}

// A separate, operator-scoped Meta test sender. No workspace default or user-supplied recipient.
export async function reviewCatalog(route: WhatsAppRoute, credential: string) {
  if (
    !route.sandbox ||
    route.enabled ||
    !route.number ||
    !/^\+1555\d{7}$/.test(route.number) ||
    typeof credential !== "string" ||
    !/^[a-zA-Z0-9_.~-]{40,4096}$/.test(credential)
  )
    throw Error("Sandbox access required");
  const c = { ...route, token: credential };
  await verifyNumber(c, route.number);
  const rows = await fetchTemplates(c);
  const selected = rows.find(
    (t) =>
      t.name === "hello_world" &&
      t.language === "en_US" &&
      t.state === "approved",
  );
  return {
    count: rows.length,
    selected,
    templates: rows
      .slice(0, 30)
      .map((t) => ({ name: t.name, language: t.language, state: t.state })),
  };
}
export async function sendReview(
  route: WhatsAppRoute,
  credential: string,
  request: string,
  reserve: () => Promise<string | null>,
) {
  const { selected } = await reviewCatalog(route, credential);
  if (!selected) return null;
  const dest = await reserve();
  if (!dest || dest !== indianMobile(dest)) return null;
  const id = await postTemplate(
    { ...route, token: credential },
    dest,
    request,
    selected,
  );
  return { id, dest };
}
