import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import {
  createAiCallProvider,
  resolveAiCallSecret,
} from "./providers/factory";

import {
  createBlandWebhookToken,
} from "./webhook-signature";

import type {
  JsonObject,
} from "./providers/contract";

type ClaimedJob = {
  lead_id: string;
  id: string;
  organization_id: string;
  provider_connection_id: string;
  script_template_id: string;
  voice_id: string | null;
  phone_number: string;
  contact_name: string | null;
  language_code: string;
  script_variables: JsonObject;
  call_context: JsonObject;
  metadata: JsonObject;
};

type ProviderConnection = {
  id: string;
  provider_id: string;
  status: string;
  credentials_reference: string | null;
  webhook_secret_reference: string | null;
  outbound_phone_number: string | null;
  default_voice_id: string | null;
  default_language_code: string;
};

type Provider = {
  provider_code: string;
  api_base_url: string | null;
  status: string;
};

type ScriptTemplate = {
  status: string;
  opening_message: string;
  system_prompt: string;
  objection_handling_prompt: string | null;
  closing_prompt: string | null;
  recording_disclosure_text: string | null;
  maximum_call_duration_seconds: number;
  allow_recording: boolean;
};

type Voice = {
  provider_voice_id: string;
  is_active: boolean;
};

type CallAttempt = {
  id: string;
};

export type DispatchNextAiCallInput = {
  indiaPilot?: { connection: string; target: string; from: string };
  workerId: string;
  webhookBaseUrl: string;
  organizationId?: string | null;
  lockMinutes?: number;
};

export type DispatchNextAiCallResult =
  | {
      status: "empty";
    }
  | {
      status: "initiated";
      jobId: string;
      attemptId: string;
      providerCallId: string;
    }
  | {
      status: "failed" | "blocked" | "reconciliation_required";
      jobId: string;
      attemptId: string | null;
      message: string;
    };

const templateFallbacks: Record<string, string> = {
  project_name: "your property enquiry",
};

function interpolateTemplate(
  template: string,
  variables: JsonObject,
) {
  return template.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (match, key: string) => {
      const value =
        variables[key];

      if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        return String(value);
      }

      return templateFallbacks[key] ?? match;
    },
  );
}

function buildTask(
  script: ScriptTemplate,
  variables: JsonObject,
) {
  const sections = [
    interpolateTemplate(
      script.system_prompt,
      variables,
    ),

    script.recording_disclosure_text
      ? `Recording disclosure:\n${interpolateTemplate(
          script.recording_disclosure_text,
          variables,
        )}`
      : null,

    script.objection_handling_prompt
      ? `Objection handling:\n${interpolateTemplate(
          script.objection_handling_prompt,
          variables,
        )}`
      : null,

    script.closing_prompt
      ? `Closing instructions:\n${interpolateTemplate(
          script.closing_prompt,
          variables,
        )}`
      : null,
  ];

  // Apply after the template's closing instructions so ambiguous speech does
  // not become an unsupported assumption that the recipient wants to stop.
  sections.push([
    "Conversation clarification and closing rules:",
    "These rules take precedence over conflicting closing instructions above. Always respect an explicit refusal, stop request, do-not-call request, or request to end the call immediately.",
    "An interruption, brief acknowledgement, unclear transcription, or short pause alone does not mean the customer is busy, uninterested, or wants to end the call. Never invent that intention.",
    "When the customer interrupts, stop speaking, listen to their full response, and continue from the unanswered question. Do not restart the introduction.",
    "Treat clear Hindi acknowledgements such as 'haan', 'haan ji', and 'ji' as acknowledgements in context, not as consent to a site visit or permission for another action. Do not silently reinterpret unrelated transcribed words as agreement.",
    "If a response is unclear or seems unrelated, ask one short clarification in the conversation's language, then wait for the answer. Do not repeat 'Can you hear me?' when a meaningful answer was already received.",
    "For a purchase timeline such as 'do se teen mahine' or 'दो से तीन महीने', retain the two-to-three-month range. If uncertain, ask 'Kya aapne do se teen mahine kaha?' rather than treating the response as silence.",
    "For an unfamiliar, ambiguous, or possibly misheard location or project name, repeat the name and ask the customer to confirm or spell it. Never silently substitute a familiar locality; if still unclear, record it as unconfirmed.",
    "Keep track of unanswered questions. If interrupted before property type or BHK is answered, return to that question after listening. A budget answer does not answer the BHK question.",
    "Before normal closing, briefly read back the confirmed location, total budget, purchase purpose, timeline, financing need, and next step, and allow corrections. Do not fill gaps with guesses or answers from older calls.",
    "Keep total budget, down payment, and loan amount separate. If the customer wants project details before choosing a visit, record details first, not a confirmed site visit. Working-hours availability is not a booked appointment.",
    "Make at most two clarification attempts for the same unclear answer. If the customer is still responding but the answer remains unclear, leave that answer unknown and move to the next relevant question without guessing.",
    "Before a normal qualification closing, ask the customer's preferred next step if it has not been answered: site visit, details first, or a callback. Ask one question at a time and wait. Do not assume a preference or promise an action that has not been arranged.",
    "If there is genuinely no audible response after two brief connection checks with time to answer, politely explain that you cannot hear the customer and close. Do not claim they are busy, mark unanswered questions as answered, or promise an automatic callback.",
    "Only use a normal thank-you closing after the customer has had a chance to answer the next-step question; explicit stop requests and genuine connection failure remain exceptions.",
  ].join("\n"));

  return sections
    .filter(
      (section): section is string =>
        Boolean(section),
    )
    .join("\n\n");
}

function buildWebhookUrl(
  baseUrl: string,
  connectionId: string,
  webhookToken: string,
) {
  const cleanBaseUrl =
    baseUrl.trim();

  if (!cleanBaseUrl) {
    throw new Error(
      "AI calling webhook base URL is required.",
    );
  }

  const webhookUrl =
    new URL(
      `/api/ai-calling/webhooks/bland/${connectionId}`,
      cleanBaseUrl,
    );

  webhookUrl.searchParams.set(
    "token",
    webhookToken,
  );

  return webhookUrl.toString();
}

export async function dispatchNextAiCall(
  input: DispatchNextAiCallInput,
): Promise<DispatchNextAiCallResult> {
  const workerId =
    input.workerId.trim();

  if (!workerId) {
    throw new Error(
      "AI calling worker ID is required.",
    );
  }

  const admin =
    createAdminClient();

  const {
    data: claimedJobData,
    error: claimError,
  } = input.indiaPilot ? await admin.rpc("claim_india_pilot", {
    org: input.organizationId, connection_id:input.indiaPilot.connection,
    test_phone:input.indiaPilot.target, worker: workerId,
  }) : await admin.rpc(
    "claim_ai_call_job",
    {
      requested_worker_id:
        workerId,

      requested_organization_id:
        input.organizationId ?? null,

      requested_lock_minutes:
        input.lockMinutes ?? 10,
    },
  );

  if (claimError) {
    throw new Error(
      `Unable to claim AI call job: ${claimError.message}`,
    );
  }

  if (!claimedJobData?.id) {
    return {
      status: "empty",
    };
  }

  const job =
  claimedJobData as unknown as ClaimedJob;

  let attemptId: string | null =
    null;

  let dispatchAuthorizationStarted = false;

  try {
    const [
      connectionResult,
      scriptResult,
    ] = await Promise.all([
      admin
        .from(
          "ai_call_provider_connections",
        )
        .select(
          [
            "id",
            "provider_id",
            "status",
            "credentials_reference",
            "webhook_secret_reference",
            "outbound_phone_number",
            "default_voice_id",
            "default_language_code",
          ].join(","),
        )
        .eq(
          "id",
          job.provider_connection_id,
        )
        .eq("organization_id", job.organization_id)
        .single(),

      admin
        .from(
          "ai_call_script_templates",
        )
        .select(
          [
            "status",
            "opening_message",
            "system_prompt",
            "objection_handling_prompt",
            "closing_prompt",
            "recording_disclosure_text",
            "maximum_call_duration_seconds",
            "allow_recording",
          ].join(","),
        )
        .eq(
          "id",
          job.script_template_id,
        )
        .eq("organization_id", job.organization_id)
        .single(),
    ]);

    if (connectionResult.error) {
      throw new Error(
        `Unable to load provider connection: ${connectionResult.error.message}`,
      );
    }

    if (scriptResult.error) {
      throw new Error(
        `Unable to load calling script: ${scriptResult.error.message}`,
      );
    }

    const connection =
        connectionResult.data as unknown as ProviderConnection;

    const script =
    scriptResult.data as unknown as ScriptTemplate;

    if (connection.status !== "active") {
      throw new Error(
        "AI calling provider connection is not active.",
      );
    }

    if (script.status !== "active") {
      throw new Error(
        "AI calling script template is not active.",
      );
    }

    const {
      data: providerData,
      error: providerError,
    } = await admin
      .from("ai_call_providers")
      .select(
        "provider_code, api_base_url, status",
      )
      .eq(
        "id",
        connection.provider_id,
      )
      .single();

    if (providerError) {
      throw new Error(
        `Unable to load AI calling provider: ${providerError.message}`,
      );
    }

    const provider =
        providerData as unknown as Provider;

    if (provider.status !== "active") {
      throw new Error(
        "AI calling provider is not active.",
      );
    }

    let providerVoiceId =
      connection.default_voice_id;

    if (job.voice_id) {
      const {
        data: voiceData,
        error: voiceError,
      } = await admin
        .from("ai_call_voices")
        .select(
          "provider_voice_id, is_active",
        )
        .eq(
          "id",
          job.voice_id,
        )
        .single();

      if (voiceError) {
        throw new Error(
          `Unable to load AI calling voice: ${voiceError.message}`,
        );
      }

      const voice =
          voiceData as unknown as Voice;

      if (!voice.is_active) {
        throw new Error(
          "Selected AI calling voice is inactive.",
        );
      }

      providerVoiceId =
        voice.provider_voice_id;
    }

    const variables: JsonObject = {
      ...job.script_variables,

      contact_name:
        job.contact_name ?? "",

      phone_number:
        job.phone_number,
    };

    const task =
      buildTask(
        script,
        variables,
      );

    const firstSentence =
      interpolateTemplate(
        script.opening_message,
        variables,
      );

    const isBolna = provider.provider_code === "bolna";
    if (input.indiaPilot && (!isBolna || input.organizationId !== job.organization_id ||
        input.indiaPilot.connection !== connection.id || input.indiaPilot.from !== connection.outbound_phone_number ||
        input.indiaPilot.target !== job.phone_number || script.allow_recording)) {
      throw new Error("This job is outside the approved Indian pilot.");
    }
    const webhookUrl = isBolna ? "" : buildWebhookUrl(input.webhookBaseUrl, connection.id,
      createBlandWebhookToken(connection.id, resolveAiCallSecret(connection.webhook_secret_reference)));

    const providerRequest: JsonObject = {
      provider_code:
        provider.provider_code,

      phone_number:
        job.phone_number,

      from_phone_number:
        connection.outbound_phone_number,

      voice_id:
        providerVoiceId,

      language_code:
        job.language_code ||
        connection.default_language_code,

      result_source: isBolna ? "execution_lookup" : "webhook",

      maximum_duration_seconds:
        script.maximum_call_duration_seconds,

      record_call:
        script.allow_recording,
    };

    const {
      data: attemptData,
      error: attemptError,
    } = await admin.rpc(
      "start_ai_call_attempt",
      {
        requested_call_job_id:
          job.id,

        requested_provider_request:
          providerRequest,

        requested_from_phone_number:
          connection.outbound_phone_number,
      },
    );

    if (attemptError) {
      throw new Error(
        `Unable to start AI call attempt: ${attemptError.message}`,
      );
    }

    const attempt =
        attemptData as unknown as CallAttempt;

    attemptId =
      attempt.id;

    const adapter =
      createAiCallProvider({
        organizationId: job.organization_id,
        connectionId: connection.id,
        providerCode:
          provider.provider_code,

        credentialsReference:
          connection.credentials_reference,

        apiBaseUrl:
          provider.api_base_url,
      });

    // The durable hold is committed before contacting the provider. If this RPC
    // times out after committing, fail closed: never send or retry the request.
    dispatchAuthorizationStarted = true;
    const { data: authorization, error: authorizationError } = await admin.rpc(
      "authorize_ai_call_dispatch",
      { requested_call_attempt_id: attempt.id },
    );
    if (authorizationError || !authorization) {
      throw new Error("Dispatch authorization could not be confirmed.");
    }
    if (authorization.authorized !== true) {
      return {
        status: authorization.reason === "INELIGIBLE"
          ? "blocked" : "reconciliation_required",
        jobId: job.id,
        attemptId: attempt.id,
        message: "Call was not sent. Review the job before retrying.",
      };
    }

    if (isBolna) {
      const reservation = await admin.rpc("reserve_india_contact", {
        org: job.organization_id, buyer: job.lead_id, dest: job.phone_number,
        medium: "bolna", request_id: attempt.id, actor: null, template_name: null, evidence: null,
      });
      if (reservation.error || reservation.data !== true) throw new Error("Call held for review.");
    }
    const dispatchResult =
      await adapter.dispatchCall({
        attemptId:
          attempt.id,

        jobId:
          job.id,

        phoneNumber:
          job.phone_number,

        fromPhoneNumber:
          connection.outbound_phone_number,

        voiceId:
          providerVoiceId,

        languageCode:
          job.language_code ||
          connection.default_language_code,

        task,

        firstSentence,

        maximumDurationSeconds:
          script.maximum_call_duration_seconds,

        webhookUrl,

        recordCall:
          script.allow_recording,

        requestData: {
          ...variables,
          ...job.call_context,
        },

        metadata: {
          ...job.metadata,

          organization_id:
            job.organization_id,

          provider_connection_id:
            connection.id,
        },
      });

    const {
      error: initiatedError,
    } = await admin.rpc(
      "mark_ai_call_initiated",
      {
        requested_call_attempt_id:
          attempt.id,

        requested_provider_call_id:
          dispatchResult.providerCallId,

        requested_provider_response:
          dispatchResult.providerResponse,

        requested_provider_batch_id:
          null,
      },
    );

    if (initiatedError) {
      throw new Error(
        `Call started, but initiation could not be recorded: ${initiatedError.message}`,
      );
    }

    return {
      status: "initiated",
      jobId: job.id,
      attemptId: attempt.id,
      providerCallId:
        dispatchResult.providerCallId,
    };
  } catch {
    // Never complete an ambiguous dispatch as "failed": completion schedules a
    // retry, even when the provider has accepted the original call. Keep the
    // durable hold (or pre-provider dispatching state) for operator review.
    return {
      status: dispatchAuthorizationStarted ? "reconciliation_required" : "failed",
      jobId: job.id,
      attemptId,
      message: dispatchAuthorizationStarted
        ? "Dispatch outcome requires reconciliation. Do not redial this job."
        : "Dispatch preparation failed. Review the job before retrying.",
    };
  }
}
