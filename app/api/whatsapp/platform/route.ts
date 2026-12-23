import { createAdminClient } from "@/lib/supabase/admin";
import { platform } from "@/lib/engagement/embedded";
import {
  sameSecret,
  metaEvents,
  verifyMeta,
  verifiedEvents,
} from "@/lib/engagement/whatsapp";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (status: number) => new Response(null, { status });
export async function GET(request: Request) {
  const c = platform(),
    q = new URL(request.url).searchParams,
    challenge = q.get("hub.challenge");
  if (
    !c ||
    !challenge ||
    q.get("hub.mode") !== "subscribe" ||
    !sameSecret(q.get("hub.verify_token") || "", c.verify)
  )
    return reply(403);
  return new Response(challenge, {
    headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
  });
}
export async function POST(request: Request) {
  const c = platform();
  if (!c) return reply(503);
  if (Number(request.headers.get("content-length")) > 1048576)
    return reply(413);
  const raw = await request.text(),
    sig = request.headers.get("x-hub-signature-256");
  if (Buffer.byteLength(raw) > 1048576) return reply(413);
  if (!verifyMeta(raw, sig, c.secret)) return reply(403);
  try {
    const payload = JSON.parse(raw);
    if (
      payload.object !== "whatsapp_business_account" ||
      !Array.isArray(payload.entry)
    )
      return reply(200);
    const accounts = Array.from(
      new Set<string>(
        payload.entry
          .map((e: { id?: string }) => e?.id)
          .filter(
            (id: unknown) => typeof id === "string" && /^\d{4,32}$/.test(id),
          ),
      ),
    );
    if (!accounts.length) return reply(200);
    if (accounts.length > 100) return reply(413);
    const db = createAdminClient();
    const { data, error } = await db
      .from("wa_platform_connections")
      .select("organization_id,waba_id,sender_id")
      .eq("app_id", c.app)
      .in("waba_id", accounts)
      .not("connected_at", "is", null)
      .is("revoked_at", null);
    if (error) return reply(503);
    // Sandbox status receipts never enter a customer inbox. Ignore unrecognized account IDs.
    const external = accounts.filter(
      (id) => !data.some((row) => row.waba_id === id),
    );
    if (
      external.length &&
      payload.entry.some(
        (entry: { changes?: { value?: { statuses?: unknown[] } }[] }) =>
          entry.changes?.some((change) => change.value?.statuses?.length),
      )
    ) {
      const tests = await db
        .from("wa_review_tests")
        .select("waba_id,sender_id")
        .eq("app_id", c.app)
        .in("waba_id", external)
        .not("claimed_at", "is", null);
      if (tests.error) return reply(503);
      for (const t of tests.data) {
        for (const event of metaEvents(raw, t.waba_id, t.sender_id)) {
          if (!["sent", "delivered", "read", "failed"].includes(event.state))
            continue;
          const saved = await db.rpc("wa_review_receipt", {
            app: c.app,
            account: t.waba_id,
            sender: t.sender_id,
            dest: event.phone,
            mid: event.id,
            receipt: event.state,
            request_ref: event.requestId ?? null,
          });
          if (saved.error) return reply(503);
        }
      }
    }
    const events = verifiedEvents(
      raw,
      sig,
      data.map((row) => ({
        org: row.organization_id,
        waba: row.waba_id,
        sender: row.sender_id,
        secret: c.secret,
        verify: c.verify,
        version: c.version,
        sandbox: false,
        enabled: false,
      })),
    );
    for (const event of events ?? []) {
      const result = await db.rpc("receive_workspace_whatsapp", event);
      if (result.error) return reply(503);
    }
    return reply(200);
  } catch {
    return reply(503);
  }
}
