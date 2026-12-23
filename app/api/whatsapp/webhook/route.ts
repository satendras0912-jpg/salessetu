import { createAdminClient } from "@/lib/supabase/admin";
import { metaEvents, sameSecret, verifyMeta, webhookConfig } from "@/lib/engagement/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (status: number) => new Response(null,{status});

export async function GET(request: Request) {
  const c = webhookConfig();
  const q = new URL(request.url).searchParams;
  const challenge = q.get("hub.challenge");
  if (!c || !challenge || q.get("hub.mode") !== "subscribe" ||
      !sameSecret(q.get("hub.verify_token") ?? "",c.verify)) return reply(403);
  return new Response(challenge,{headers:{"Cache-Control":"no-store","Content-Type":"text/plain"}});
}

export async function POST(request: Request) {
  const c = webhookConfig();
  if (!c) return reply(503);
  if (Number(request.headers.get("content-length")) > 1048576) return reply(413);
  const raw = await request.text();
  if (raw.length > 1048576) return reply(413);
  if (!verifyMeta(raw,request.headers.get("x-hub-signature-256"),c.secret)) return reply(403);
  try {
    const admin = createAdminClient();
    for (const event of metaEvents(raw,c.waba,c.sender)) {
      const {error} = await admin.rpc("record_india_whatsapp_event", {
        org:c.org, dest:event.phone, message_id:event.id, new_state:event.state,
        content:event.body ?? null, correlation:event.requestId ?? null,
      });
      if (error) return reply(503);
    }
    return reply(200);
  } catch { return reply(503); }
}
