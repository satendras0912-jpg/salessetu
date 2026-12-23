"use server";
import { recordingCredential, sessionKey } from "@/lib/engagement/recording";
import { createHash, randomBytes } from "node:crypto";
import { reviewAccess } from "@/lib/engagement/review";
import { reviewCatalog } from "@/lib/engagement/whatsapp";

export async function manageReview(id: string, action: "issue" | "revoke") {
  const ctx = await reviewAccess("manage");
  if (
    !ctx ||
    ctx.data.id !== id ||
    !(action === "issue" || action === "revoke")
  )
    return null;
  const issue = action === "issue";
  const end = Math.min(
    Date.parse(ctx.data.created_at) + 30 * 86400000,
    Date.now() + 7 * 86400000,
  );
  if (
    issue &&
    (!ctx.data.synced_at ||
      !["accepted", "sent", "delivered", "read"].includes(ctx.data.state) ||
      end <= Date.now())
  )
    return null;
  const key = issue ? "ssr_" + randomBytes(32).toString("base64url") : null;
  const until = key ? new Date(end).toISOString() : null;
  const { data, error } = await ctx.db
    .from("wa_review_tests")
    .update({
      guest_hash: key ? createHash("sha256").update(key).digest("hex") : null,
      guest_until: until,
    })
    .eq("id", id)
    .eq("purpose", "recording")
    .eq("organization_id", ctx.org)
    .eq("actor_id", ctx.actor)
    .eq("app_id", ctx.cfg.app)
    .select("id")
    .single();
  return error || !data ? null : { key, until };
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
