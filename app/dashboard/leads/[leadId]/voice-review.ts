"use server";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  BolnaAdapter,
  bolnaConfig,
  stopRequested,
} from "@/lib/ai-calling/providers/bolna";
import { indianMobile } from "@/lib/engagement/phone";
import { protectedText, transcriptAllowed } from "@/lib/voice/results";

export type ReviewResult = {
  message: string;
  summary?: string;
  transcript?: string;
};

export async function reviewVoiceResult(
  _: ReviewResult,
  form: FormData,
): Promise<ReviewResult> {
  const { context } = await requirePermissionAccess({
    allOf: [
      "leads.view",
      "ai_calling.review_transcripts",
      "ai_calling.review_qualification",
    ],
  });
  const org = context.organization?.id,
    buyer = String(form.get("leadId")),
    attempt = String(form.get("attempt"));
  const blocked = {
    message:
      "Call review unavailable. Check access, result status and transcript permission.",
  };
  if (
    !org ||
    !context.membership?.isOwner ||
    context.membership.organizationId !== org ||
    org !== form.get("org")
  )
    return blocked;
  const config = bolnaConfig(org);
  if (!config) return blocked;
  try {
    const user = await createClient();
    const { data: lead } = await user
      .from("leads")
      .select("phone,do_not_call,consent_status")
      .eq("organization_id", org)
      .eq("id", buyer)
      .is("deleted_at", null)
      .single();
    if (
      !lead ||
      lead.do_not_call !== false ||
      lead.consent_status === "withdrawn" ||
      indianMobile(lead.phone) !== config.target
    )
      return blocked;
    const db = createAdminClient();
    const { data: receipt } = await db
      .from("engagement_messages")
      .select("provider_id,created_at")
      .eq("organization_id", org)
      .eq("lead_id", buyer)
      .eq("id", attempt)
      .eq("channel", "bolna")
      .eq("phone", config.target)
      .eq("state", "synced")
      .single();
    if (!receipt?.provider_id) return blocked;
    const { data: call } = await db
      .from("ai_call_attempts")
      .select("id")
      .eq("organization_id", org)
      .eq("id", attempt)
      .eq("provider_connection_id", config.connection)
      .eq("provider_call_id", receipt.provider_id)
      .eq("from_phone_number", config.from)
      .eq("to_phone_number", config.target)
      .eq("status", "completed")
      .single();
    if (!call) return blocked;
    const { data: score } = await db
      .from("ai_call_qualification_results")
      .select("status,normalized_score,recommended_action")
      .eq("organization_id", org)
      .eq("lead_id", buyer)
      .eq("call_attempt_id", attempt)
      .single();
    const result = {
      message: score
        ? [
            score.status,
            score.normalized_score + "/100",
            score.recommended_action,
          ]
            .filter(Boolean)
            .join(" · ")
            .replaceAll("_", " ")
        : "Score pending review.",
    };
    const { data: consent } = await db
      .from("ai_call_consents")
      .select(
        "consent_status,withdrawn_at,created_at,expires_at,evidence_data,lead_id",
      )
      .eq("organization_id", org)
      .eq("phone_number", config.target)
      .eq("consent_type", "outbound_ai_call")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (
      consent?.lead_id !== buyer ||
      !transcriptAllowed(consent, receipt.created_at)
    )
      return {
        ...result,
        summary:
          "Transcript and summary withheld. Separate permission is required.",
      };
    const execution = await new BolnaAdapter(org, config.connection).execution(
      receipt.provider_id,
    );
    if (
      execution.status !== "completed" ||
      stopRequested(execution) ||
      execution.user_number !== config.target
    )
      return blocked;
    return {
      ...result,
      summary: protectedText(execution.summary) || "No summary available.",
      transcript:
        protectedText(execution.transcript) || "No transcript available.",
    };
  } catch {
    return blocked;
  }
}
