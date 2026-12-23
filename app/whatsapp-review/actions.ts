"use server";
import { recordingCredential } from "@/lib/engagement/recording";
import { reviewAccess } from "@/lib/engagement/review";
import { reviewCatalog, sendReview } from "@/lib/engagement/whatsapp";

export async function catalog(test: string, credential: string) {
  const ctx = await reviewAccess();
  if (!ctx || ctx.data.id !== test) return null;
  try {
    return await reviewCatalog(ctx.route, credential);
  } catch {
    return null;
  }
}
export async function testStatus(test: string) {
  const ctx = await reviewAccess();
  if (!ctx || ctx.data.id !== test) return null;
  return { state: String(ctx.data.state), time: String(ctx.data.updated_at) };
}
export async function testSend(
  test: string,
  credential: string,
  confirmed: boolean,
  recording = false,
) {
  const ctx = await reviewAccess(recording === true ? "recording" : "initial");
  if (
    (recording && !ctx?.data.synced_at) ||
    !ctx ||
    ctx.data.id !== test ||
    confirmed !== true ||
    ctx.data.state !== "ready"
  )
    return "blocked";
  const { db, actor, org, route, cfg } = ctx;
  const scope = { app: cfg.app, account: route.waba, sender: route.sender };
  let held = false;
  try {
    const result = await sendReview(
      route,
      recording === true ? recordingCredential(ctx, credential) : credential,
      test,
      async () => {
        const claim = await db.rpc("claim_wa_review", {
          tid: test,
          org,
          actor,
          ...scope,
        });
        if (claim.error || !claim.data) return null;
        held = true;
        return claim.data;
      },
    );
    if (!result) return "blocked";
    const saved = await db.rpc("wa_review_receipt", {
      ...scope,
      dest: result.dest,
      mid: result.id,
      receipt: "accepted",
      request_ref: test,
    });
    return saved.error ? "review" : "accepted";
  } catch {
    return held ? "review" : "blocked";
  }
}
