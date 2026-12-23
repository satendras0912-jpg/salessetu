import { createAdminClient } from "@/lib/supabase/admin";
import {
  verifiedEvents,
  whatsappRoutes,
  sameSecret,
} from "@/lib/engagement/whatsapp";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (status: number) => new Response(null, { status });
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const challenge = q.get("hub.challenge");
  try {
    if (
      !challenge ||
      q.get("hub.mode") !== "subscribe" ||
      !whatsappRoutes().some((r) =>
        sameSecret(q.get("hub.verify_token") ?? "", r.verify),
      )
    )
      return reply(403);
    return new Response(challenge, {
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" },
    });
  } catch {
    return reply(503);
  }
}
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length")) > 1048576)
    return reply(413);
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 1048576) return reply(413);
  try {
    const routes = whatsappRoutes();
    if (!routes.length) return reply(503);
    const events = verifiedEvents(
      raw,
      request.headers.get("x-hub-signature-256"),
      routes,
    );
    if (!events) return reply(403);
    if (!events.length) return reply(200);
    const admin = createAdminClient();
    for (const event of events) {
      const { error } = await admin.rpc("receive_workspace_whatsapp", event);
      if (error) return reply(503);
    }
    return reply(200);
  } catch {
    return reply(503);
  }
}
