"use server";
import { recordingCredential, sessionKey } from "@/lib/engagement/recording";
import { createHash, randomBytes } from "node:crypto";
import { reviewAccess } from "@/lib/engagement/review";
import { reviewCatalog } from "@/lib/engagement/whatsapp";

export async function manageReview(
  id: string,
  action: "annual" | "issue" | "revoke",
  expectedEnd: string | null,
) {
  const ctx = await reviewAccess("manage");
  if (
    !ctx ||
    ctx.data.id !== id ||
    ctx.until !== expectedEnd ||
    !["annual", "issue", "revoke"].includes(action)
  )
    return null;

  const key =
    action === "revoke" ? null : "ssr_" + randomBytes(32).toString("base64url");
  const { data, error } = await ctx.db
    .rpc("manage_wa_review_key", {
      test_id: ctx.data.id,
      tenant_id: ctx.org,
      owner_id: ctx.actor,
      platform_app: ctx.cfg.app,
      prior_end: ctx.data.guest_until,
      operation: action,
      key_digest: key ? createHash("sha256").update(key).digest("hex") : null,
    })
    .single<{ expires: string | null }>();
  if (error || !data) return null;
  const until = data.expires;
  if (key && (!until || !(Date.parse(until) > Date.now()))) return null;
  return { key, until };
}

export async function recordingCatalog(test: string, credential: string) {
  const ctx = await reviewAccess("recording");
  if (!ctx || ctx.data.id !== test || ctx.data.state !== "ready") return null;
  try {
    const r = await reviewCatalog(
      ctx.route,
      recordingCredential(ctx, credential),
    );
    if (!r.selected) return null;
    const { data, error } = await ctx.db
      .from("wa_review_tests")
      .update({ catalog_count: r.count, synced_at: new Date().toISOString() })
      .eq("id", test)
      .eq("purpose", "recording")
      .eq("state", "ready")
      .gt("expires_at", new Date().toISOString())
      .select("id")
      .single();
    if (error || !data) return null;
    // The recording never renders other templates or provider-supplied free text.
    return { count: r.count };
  } catch {
    return null;
  }
}
export async function recordingStatus(test: string) {
  const ctx = await reviewAccess("recording");
  if (!ctx || ctx.data.id !== test) return null;
  return {
    state: String(ctx.data.state),
    time: Date.parse(ctx.data.updated_at),
  };
}

export async function loginForTest(
  test: string,
  value: string,
  kind: "token" | "code",
) {
  const ctx = await reviewAccess("recording");
  if (!ctx || ctx.data.id !== test || ctx.data.state !== "ready") return null;
  try {
    return await sessionKey(ctx, value, kind);
  } catch {
    return null;
  }
}
