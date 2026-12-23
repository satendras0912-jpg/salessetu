import "server-only";
import { usageFields } from "@/lib/voice/results";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  BolnaAdapter,
  bolnaConfig,
  stopRequested,
} from "@/lib/ai-calling/providers/bolna";
import { processAiCallQualification } from "@/lib/ai-calling/qualification-service";
import { routeAiCallQualification } from "@/lib/ai-calling/post-call-routing-service";

export async function syncQualification(org: string, buyer: string) {
  const c = bolnaConfig(org);
  if (!c) return "Calling setup is incomplete.";
  const db = createAdminClient();
  const { data: held, error } = await db
    .from("engagement_messages")
    .select("id")
    .eq("organization_id", org)
    .eq("lead_id", buyer)
    .eq("phone", c.target)
    .eq("channel", "bolna")
    .eq("state", "held")
    .maybeSingle();
  if (error || !held) return "No pending pilot result for this buyer.";
  const attempt = await db
    .from("ai_call_attempts")
    .select("provider_call_id,call_job_id")
    .eq("organization_id", org)
    .eq("provider_connection_id", c.connection)
    .eq("id", held.id)
    .eq("to_phone_number", c.target)
    .eq("from_phone_number", c.from)
    .eq("status", "initiated")
    .single();
  const executionId = attempt.data?.provider_call_id;
  if (attempt.error || !executionId)
    return "Check the original attempt with Bolna. Do not redial.";
  const job = await db
    .from("ai_call_jobs")
    .select("id")
    .eq("id", attempt.data!.call_job_id)
    .eq("organization_id", org)
    .eq("lead_id", buyer)
    .eq("provider_connection_id", c.connection)
    .eq("status", "in_progress")
    .single();
  if (job.error || !job.data) throw new Error("Job mismatch");
  const execution = await new BolnaAdapter(org, c.connection).execution(
    executionId,
  );
  const stopped = stopRequested(execution);
  const failed = [
    "busy",
    "no-answer",
    "no_answer",
    "failed",
    "canceled",
    "cancelled",
    "voicemail",
  ].includes(String(execution.status));
  if (execution.status !== "completed" && !failed)
    return "Result pending. Check again after the call ends.";
  // One writer owns the result. A failed write stays visible for manual reconciliation.
  const lock = await db
    .from("engagement_messages")
    .update({ state: "processing", provider_id: executionId })
    .eq("organization_id", org)
    .eq("id", held.id)
    .eq("state", "held")
    .select("id")
    .single();
  if (lock.error || !lock.data) throw new Error("Already processing");
  if (stopped) {
    const stop = await db
      .from("leads")
      .update({ do_not_call: true })
      .eq("organization_id", org)
      .eq("id", buyer)
      .select("id")
      .single();
    if (stop.error || !stop.data) throw new Error("Review opt-out");
    const suppressed = await db.from("ai_call_suppression_list").upsert(
      {
        organization_id: org,
        phone_number: c.target,
        lead_id: buyer,
        suppression_type: "do_not_call",
        is_active: true,
        active_from: new Date().toISOString(),
        active_until: null,
        source: "bolna",
      },
      { onConflict: "organization_id,phone_number,suppression_type" },
    );
    if (suppressed.error) throw new Error("Review suppression");
  } else if (!failed) {
    const qualification = await processAiCallQualification({
      organizationId: org,
      callAttemptId: held.id,
      providerConnectionId: c.connection,
      providerCallId: executionId,
      verifiedBolnaExecution: execution,
    });
    if (!qualification.processed)
      throw new Error("Qualification needs manual review");
    await routeAiCallQualification(held.id);
  }
  const completed = await db.rpc("complete_ai_call_attempt", {
    requested_call_attempt_id: held.id,
    requested_status: failed ? "cancelled" : "completed",
    ...usageFields(execution),
    requested_result_data: {
      bolna_status: execution.status,
      contact_stopped: stopped,
    },
  });
  if (completed.error) throw new Error("Reconcile completion");
  const saved = await db
    .from("engagement_messages")
    .update({ state: stopped ? "stop" : failed ? "failed" : "synced" })
    .eq("id", held.id)
    .eq("organization_id", org)
    .eq("state", "processing")
    .select("id")
    .single();
  if (saved.error || !saved.data) throw new Error("Reconcile result");
  return stopped
    ? "Opt-out recorded."
    : failed
      ? "Call closed without qualification. No redial scheduled."
      : "Qualification synced. Review the buyer’s next step.";
}
