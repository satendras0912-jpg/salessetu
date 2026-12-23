import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { platform } from "./embedded";
import { owner } from "./workspace";
export async function reviewAccess(
  mode: "initial" | "recording" | "manage" = "initial",
) {
  const { org, actor } = await owner();
  const cfg = platform();
  if (!cfg) return null;
  const db = createAdminClient();
  const query = db
    .from("wa_review_tests")
    .select(
      "id,waba_id,sender_id,display_number,state,updated_at,expires_at,login_config,created_at,synced_at,guest_until",
    )
    .eq("organization_id", org)
    .eq("actor_id", actor)
    .eq("app_id", cfg.app)
    .eq("purpose", mode === "initial" ? "initial" : "recording");
  if (mode !== "manage") query.gt("expires_at", new Date().toISOString());
  const { data, error } = await query.maybeSingle();
  if (error || !data) return null;
  const a = await db
    .from("whatsapp_accounts")
    .select("waba_id,sender_id")
    .eq("organization_id", org)
    .eq("sandbox", true)
    .eq("enabled", true)
    .eq("send_enabled", false)
    .single();
  if (
    a.error ||
    a.data.sender_id === data.sender_id ||
    a.data.waba_id === data.waba_id
  )
    return null;
  const route = {
    org,
    secret: cfg.secret,
    verify: cfg.verify,
    version: cfg.version,
    sender: data.sender_id,
    waba: data.waba_id,
    number: data.display_number as string,
    sandbox: true,
    enabled: false,
  };
  return {
    actor,
    org,
    cfg,
    db,
    route,
    data,
    open: Date.parse(data.expires_at) > Date.now(),
    until: Date.parse(data.guest_until) > Date.now() ? data.guest_until : null,
  };
}
