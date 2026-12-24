"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createAdminClient } from "@/lib/supabase/admin";
import { voiceRoute } from "@/lib/ai-calling/providers/bolna";
import { setupFor, linkedParent, refresh } from "@/lib/voice/tenant";
import {
  hostedKyc,
  checkLine,
  parentConfig,
  createCandidate,
  verifyCandidate,
} from "@/lib/voice/vobiz";

const page = "/dashboard/channels";
async function handle(
  org: string,
  actor: string,
  email: string | null,
  form: FormData,
) {
  const row = await setupFor(org);
  if (!row) return page + "?notice=unavailable";
  const db = createAdminClient();
  const edit = (values: Record<string, unknown>) =>
    db
      .from("tenant_voice_setup")
      .update(values)
      .eq("organization_id", org)
      .eq("enabled", true)
      .eq("legal_name", row.legal_name)
      .eq("entity_type", row.entity_type);
  const action = form.get("step");
  const now = new Date().toISOString();

  if (action === "pause" || action === "resume" || action === "settings") {
    const raw = String(form.get("cap") ?? "");
    const style = String(form.get("style") ?? "");
    if (
      action !== "pause" &&
      (!/^(0|[1-9][0-9]{0,2}|1000)$/.test(raw) ||
        !["hindi", "hinglish"].includes(style))
    )
      throw Error("Invalid settings");
    if (action === "resume") {
      const route = voiceRoute(org);
      if (
        form.get("confirm") !== "yes" ||
        !row.pilot_authorized ||
        !route?.enabled ||
        !route.target ||
        !route.connection ||
        route.connection !== row.connection_id ||
        route.sub !== row.sub_auth_id ||
        route.agent !== row.agent_ref ||
        route.from !== row.caller_id ||
        process.env.BOLNA_PILOT_ENABLED !== "true" ||
        (await refresh(row)).calls_blocked
      )
        throw Error("Approval needed");
      await checkLine(linkedParent(row), route);
    }
    const { data, error } = await db.rpc("voice_controls", {
      org,
      actor,
      operation: action,
      cap: Number(raw),
      style,
    });
    if (error || data !== true) throw Error("Controls unavailable");
    return (
      page +
      "?notice=" +
      (action === "settings"
        ? "saved"
        : action === "pause"
          ? "paused"
          : "resumed")
    );
  }
  const finish = async (
    parent: NonNullable<ReturnType<typeof parentConfig>>,
    id: string,
    ownerEmail: string,
  ) => {
    await verifyCandidate(parent, id, row.legal_name, ownerEmail, row.entity_type);
    const saved = await db.rpc("finish_voice_setup", {
      org,
      actor,
      expected_parent: parent.id,
      expected_sub: id,
      expected_name: row.legal_name,
      expected_entity: row.entity_type,
    });
    if (saved.error || saved.data !== true) throw Error("Check link");
    return page + "?notice=linked";
  };
  if (action === "recheck") {
    const parent = parentConfig();
    if (
      !parent ||
      !email ||
      row.phase !== "review" ||
      row.parent_auth_id !== parent.id ||
      !row.pending_sub_auth_id ||
      row.initiated_by !== actor ||
      row.prepared_by !== actor
    )
      throw Error("Review required");
    return finish(parent, row.pending_sub_auth_id, email)
      .catch(() => page + "?notice=review");
  }
  if (
    row.phase === "invited" &&
    form.get("confirm") === "yes" &&
    form.get("business") === row.legal_name
  ) {
    if (action === "prepare") {
      const prepared = await edit({ prepared_by: actor, prepared_at: now })
        .eq("phase", "invited")
        .select("organization_id")
        .single();
      if (prepared.error) throw Error("Retry preparation");
      return page + "?notice=prepared";
    }
    const parent = parentConfig();
    if (action !== "start" || !email || !parent || row.prepared_by !== actor)
      throw Error("Setup required");
    const claim = await db.rpc("begin_voice_setup", { org, actor });
    if (claim.error || claim.data !== true) throw Error("Check setup");
    try {
      const receipt = await createCandidate(
        parent,
        org,
        row.legal_name,
        email,
        row.entity_type,
      );
      const saved = await edit({ ...receipt, phase: "review" })
        .eq("phase", "creating")
        .eq("initiated_by", actor)
        .select("organization_id")
        .single();
      if (saved.error || !saved.data) throw Error("Check receipt");
      return await finish(parent, receipt.pending_sub_auth_id, email);
    } catch {
      await edit({ phase: "review" })
        .eq("phase", "creating")
        .eq("initiated_by", actor);
      return page + "?notice=review";
    }
  }
  const p = linkedParent(row);
  if (
    action === "session" &&
    row.calls_blocked &&
    ["pending", "partial", "failed"].includes(row.kyc_state)
  ) {
    const cutoff = new Date(Date.now() - 60000).toISOString();
    const claim = await edit({ session_requested_at: now })
      .eq("sub_auth_id", row.sub_auth_id)
      .eq("calls_blocked", true)
      .or("session_requested_at.is.null,session_requested_at.lt." + cutoff)
      .select("organization_id")
      .maybeSingle();
    if (claim.error) throw Error("Could not check session");
    if (!claim.data) return page + "?notice=wait";
    return hostedKyc(p, row.sub_auth_id);
  }
  if (action === "refresh" || action === "bind") {
    const result = await refresh(row);
    if (result.calls_blocked || action === "refresh")
      return page + "?notice=checked";
    const route = voiceRoute(org);
    if (!route || route.sub !== row.sub_auth_id) throw Error("Line required");
    await checkLine(p, route);
    const bind = await db.rpc("bind_voice_line", {
      org,
      actor,
      sub_id: route.sub,
      agent: route.agent,
      sender: route.from,
    });
    if (bind.error || !bind.data) throw Error("Review line");
    return page + "?notice=bound";
  }
  throw Error("Unknown action");
}

export async function voiceSetupAction(form: FormData) {
  const { context } = await requirePermissionAccess({
    allOf: ["dashboard.view", "leads.view"],
  });
  const org = context.organization?.id;
  if (
    !org ||
    !context.membership?.isOwner ||
    context.membership.organizationId !== org ||
    form.get("org") !== org
  )
    redirect("/unauthorized");
  const destination = await handle(
    org,
    context.user.id,
    context.user.email,
    form,
  ).catch(() => page + "?notice=unavailable");
  revalidatePath(page);
  redirect(destination);
}
