import "server-only";
import { indianMobile } from "../../engagement/phone";
import type {
  AiCallProviderAdapter,
  AnalyzeAiCallInput,
  DispatchAiCallInput,
  JsonObject,
  JsonValue,
} from "./contract";

const idPattern = /^[a-zA-Z0-9_-]{6,128}$/;
export type VoiceRoute = {
  sub: string;
  agent: string;
  from: string;
  token: string;
  enabled: boolean;
  connection?: string;
  target?: string;
};
export function voiceRoute(org: string): VoiceRoute | null {
  try {
    const entries: Record<string, VoiceRoute> = JSON.parse(
      process.env.BOLNA_TENANTS_JSON ?? "{}",
    );
    if (
      !org ||
      !entries ||
      Array.isArray(entries) ||
      !Object.hasOwn(entries, org)
    )
      return null;
    const used = new Set<string>();
    for (const r of Object.values(entries)) {
      if (
        !r ||
        typeof r.token !== "string" ||
        !r.token.trim() ||
        typeof r.enabled !== "boolean" ||
        typeof r.sub !== "string" ||
        !/^SA_[A-Za-z0-9_-]{4,96}$/.test(r.sub) ||
        typeof r.from !== "string" ||
        !/^\+91[1-9]\d{9}$/.test(r.from) ||
        typeof r.agent !== "string" ||
        !idPattern.test(r.agent) ||
        (r.connection !== undefined &&
          (typeof r.connection !== "string" ||
            !idPattern.test(r.connection))) ||
        (r.target !== undefined &&
          (!r.target ||
            indianMobile(r.target) !== r.target ||
            r.from === r.target))
      )
        return null;
      for (const key of [r.sub, r.agent, r.from, r.connection].filter(
        Boolean,
      )) {
        if (!key || used.has(key)) return null;
        used.add(key);
      }
    }
    return entries[org];
  } catch {
    return null;
  }
}
export function bolnaConfig(org: string) {
  const route = voiceRoute(org);
  if (!route?.connection || !route.target) return null;
  return { ...route, connection: route.connection, target: route.target };
}

export function canQueueIndiaCall(org: string, phone: string | null) {
  const config = bolnaConfig(org);
  return Boolean(
    config?.enabled &&
    process.env.BOLNA_PILOT_ENABLED === "true" &&
    config.target === indianMobile(phone),
  );
}

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function field(data: JsonObject, code: string): JsonValue {
  const raw = data[code];
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object") return raw;
  const item = asObject(raw);
  if (
    item.status !== "completed" ||
    typeof item.confidence !== "number" ||
    item.confidence < 0.85
  )
    return null;
  return typeof item.objective === "object" ? null : (item.objective ?? null);
}

export class BolnaAdapter implements AiCallProviderAdapter {
  readonly providerCode = "bolna";
  private config;
  constructor(
    private readonly org: string,
    connection: string,
  ) {
    const config = bolnaConfig(org);
    if (!config || config.connection !== connection)
      throw new Error("Bolna workspace unavailable.");
    this.config = config;
  }
  private async api(path: string, body?: JsonObject) {
    const response = await fetch("https://api.bolna.ai" + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: "Bearer " + this.config.token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok)
      throw new Error("Check the Bolna execution before retrying.");
    return asObject(await response.json());
  }
  async dispatchCall(input: DispatchAiCallInput) {
    const { agent, from, target } = this.config;
    if (
      !this.config.enabled ||
      process.env.BOLNA_PILOT_ENABLED !== "true" ||
      input.fromPhoneNumber !== from ||
      indianMobile(input.phoneNumber) !== target ||
      input.recordCall
    )
      throw new Error("Indian pilot unavailable.");
    const { assertDispatchReady } = await import("../../voice/tenant");
    const style = await assertDispatchReady(this.org, this.config, {
      attempt: input.attemptId,
    });
    if (!style) throw Error("Pilot reservation required");
    const result = await this.api("/call", {
      agent_id: agent,
      recipient_phone_number: target,
      from_phone_number: from,
      user_data: {
        salessetu_attempt_id: input.attemptId,
        language: "hi-IN",
        salessetu_style: style,
      },
    });
    const id = result.execution_id;
    if (
      typeof id !== "string" ||
      !idPattern.test(id) ||
      result.error ||
      result.status === "error"
    )
      throw new Error("Execution requires review.");
    return { providerCallId: id, providerResponse: { execution_id: id } };
  }
  async execution(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid execution ID.");
    const result = await this.api("/executions/" + encodeURIComponent(id));
    if (
      (result.execution_id ?? result.id) !== id ||
      result.agent_id !== this.config.agent ||
      (result.user_number != null &&
        result.user_number !== this.config.target) ||
      (asObject(result.telephony_data).to_number != null &&
        asObject(result.telephony_data).to_number !== this.config.target) ||
      (asObject(result.telephony_data).from_number != null &&
        asObject(result.telephony_data).from_number !== this.config.from)
    )
      throw new Error("Execution mismatch.");
    return result;
  }
  async analyzeCall(input: AnalyzeAiCallInput) {
    const result =
      input.verifiedBolnaExecution ??
      (await this.execution(input.providerCallId));
    if (
      (result.execution_id ?? result.id) !== input.providerCallId ||
      result.agent_id !== this.config.agent
    )
      throw Error("Mismatched analysis");
    if (result.status !== "completed") throw new Error("Execution incomplete.");
    const data = asObject(result.extracted_data);
    const fields = Object.keys(asObject(data.qualification)).length
      ? asObject(data.qualification)
      : data;
    const answers = input.questions.map((q) => field(fields, q.questionCode));
    const stop = field(fields, "do_not_call");
    if (
      stopRequested(result) ||
      (stop !== false && String(stop).toLowerCase() !== "no")
    )
      throw new Error("Contact preference needs review.");
    if (!answers.some((v) => v != null && v !== ""))
      throw new Error("Missing extraction.");
    return {
      answers,
      creditsUsed: null,
      providerResponse: { execution_id: input.providerCallId },
    };
  }
}

export function stopRequested(result: JsonObject) {
  const data = asObject(result.extracted_data);
  return [data, asObject(data.qualification)].some((fields) => {
    const value = asObject(fields.do_not_call).objective ?? fields.do_not_call;
    const refused = ["enquiry_confirmation", "site_visit_interest"].some(
      (key) =>
        ["do_not_call", "wrong_number"].includes(
          String(asObject(fields[key]).objective ?? fields[key])
            .trim()
            .toLowerCase(),
        ),
    );
    return (
      refused ||
      ["yes", "true", "1", "do_not_call", "wrong_number", "stop"].includes(
        String(value).trim().toLowerCase(),
      )
    );
  });
}
