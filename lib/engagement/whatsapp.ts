import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { indianMobile } from "./phone";

export function webhookConfig() {
  const env = process.env;
  const org = env.ENGAGEMENT_ORG_ID, sender = env.WA_PHONE_NUMBER_ID, waba = env.WA_BUSINESS_ACCOUNT_ID;
  const secret = env.WA_APP_SECRET, verify = env.WA_VERIFY_TOKEN;
  if (!org || !sender || !waba || !/^\d+$/.test(sender) || !/^\d+$/.test(waba) ||
      !secret || secret.length < 16 || !verify || verify.length < 32 || secret === verify) return null;
  return {org,sender,waba,secret,verify};
}

export function whatsappConfig(org: string) {
  const webhook = webhookConfig();
  const env = process.env;
  const version = env.WA_GRAPH_VERSION ?? "", name = env.WA_TEMPLATE_NAME ?? "";
  const language = env.WA_TEMPLATE_LANGUAGE ?? "", token = env.WA_ACCESS_TOKEN?.trim();
  const target = env.WA_TEST_RECIPIENT;
  if (!webhook || webhook.org !== org || !token || !target || indianMobile(target) !== target ||
      !/^v\d{2}\.\d+$/.test(version) || !/^[a-z0-9_]{1,128}$/.test(name) ||
      !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language) || env.WA_PILOT_ENABLED !== "true") return null;
  return {sender:webhook.sender, version, name, language, token, target};
}

export async function sendFollowup(org: string, number: string, requestId: string) {
  const c = whatsappConfig(org);
  if (!c || number !== c.target) throw new Error("Follow-up unavailable.");
  const response = await fetch(`https://graph.facebook.com/${c.version}/${c.sender}/messages`, {
    method: "POST", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(12000),
    headers: {Authorization:"Bearer " + c.token, "Content-Type":"application/json"},
    body:JSON.stringify({ messaging_product:"whatsapp", to:number.slice(1), type:"template",
      template:{name:c.name,language:{code:c.language}}, biz_opaque_callback_data:requestId }),
  });
  if (!response.ok) throw new Error("Message needs review.");
  const data = await response.json();
  const id = data.messages?.[0]?.id;
  if (typeof id !== "string" || !id.startsWith("wamid.") || data.error) throw new Error("Missing receipt.");
  return id;
}

export function sameSecret(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length > 0 && x.length === y.length && timingSafeEqual(x,y);
}
export function verifyMeta(raw: string, header: string | null, secret: string) {
  if (!header || !secret) return false;
  return sameSecret("sha256=" + createHmac("sha256",secret).update(raw).digest("hex"),header);
}

type Change = { field: string; value: {
  metadata?: {phone_number_id?: string};
  statuses?: {id:string; status:string; recipient_id:string; biz_opaque_callback_data?:string}[];
  messages?: {id:string; from:string; text?:{body:string}; button?:{text:string;payload:string};
    interactive?:{button_reply?:{title:string;id:string}}}[];
}};
export function metaEvents(raw: string, waba: string, sender: string) {
  const payload = JSON.parse(raw) as {object:string;entry?:{id:string;changes:Change[]}[]};
  const events: {id:string; phone:string; state:string; body?:string; requestId?:string}[] = [];
  if (payload?.object !== "whatsapp_business_account") return events;
  for (const entry of payload.entry ?? []) {
    if (entry.id !== waba) continue;
    for (const {value,field} of entry.changes) {
      if (field !== "messages" || value.metadata?.phone_number_id !== sender) continue;
      for (const s of value.statuses ?? []) {
        const phone = indianMobile(s.recipient_id);
        if (phone && s.id && ["sent","delivered","read","failed"].includes(s.status))
          events.push({id:s.id,phone,state:s.status,requestId:s.biz_opaque_callback_data});
      }
      for (const m of value.messages ?? []) {
        const phone = indianMobile(m.from);
        if (!phone || !m.id) continue;
        const button = m.interactive?.button_reply;
        const text = (m.text?.body || m.button?.text || button?.title || "[Review in WhatsApp]").trim();
        const stop = [text,button?.id,m.button?.payload].some(value =>
          value && /(?:\b(?:stop|unsubscribe|opt[ _-]?out|cancel|do not (?:message|contact)|band karo|mat bhejo)\b|बंद|मत भेज|रोकें)/iu.test(value));
        events.push({id:m.id,phone,state:stop?"stop":"reply",body:text.slice(0,1000)});
      }
    }
  }
  return events;
}
