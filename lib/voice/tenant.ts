import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { bolnaConfig } from "../ai-calling/providers/bolna";
import { checkAccount, checkLine, parentConfig } from "./vobiz";

export async function setupFor(org: string) {
  const result = await createAdminClient()
    .from("tenant_voice_setup")
    .select(
      "organization_id,legal_name,entity_type,phase,prepared_by,initiated_by,pending_sub_auth_id,parent_auth_id,sub_auth_id,kyc_state,calls_blocked,checked_at,agent_ref,caller_id,connection_id,pilot_authorized,owner_enabled,monthly_call_limit,script_style",
    )
    .eq("organization_id", org)
    .eq("enabled", true)
    .maybeSingle();
  if (result.error) throw Error("Setup unavailable");
  return result.data;
}
type Setup = NonNullable<Awaited<ReturnType<typeof setupFor>>>;
type Config = NonNullable<ReturnType<typeof bolnaConfig>>;
export function linkedParent(row: Setup) {
  const parent = parentConfig();
  if (
    !parent ||
    row.phase !== "linked" ||
    row.parent_auth_id !== parent.id ||
    !row.sub_auth_id
  )
    throw Error("Workspace not connected");
  return parent;
}
export async function refresh(row: Setup) {
  const p = linkedParent(row);
  const status = await checkAccount(
    p,
    row.sub_auth_id,
    row.entity_type,
    row.legal_name,
  ).catch(() => ({ kyc_state: "review", calls_blocked: true }));
  const result = await createAdminClient()
    .from("tenant_voice_setup")
    .update({
      ...status,
      checked_at: new Date().toISOString(),
      ...(status.calls_blocked
        ? { pilot_authorized: false, owner_enabled: false }
        : {}),
    })
    .eq("organization_id", row.organization_id)
    .eq("enabled", true)
    .eq("parent_auth_id", p.id)
    .eq("legal_name", row.legal_name)
    .eq("entity_type", row.entity_type)
    .eq("sub_auth_id", row.sub_auth_id)
    .select("organization_id")
    .single();
  if (result.error) throw Error("Verification unavailable");
  return status;
}
function paired(row: Setup | null, config: Config) {
  return (
    row &&
    row.pilot_authorized === true &&
    row.owner_enabled === true &&
    row.monthly_call_limit > 0 &&
    row.kyc_state === "verified" &&
    row.calls_blocked === false &&
    row.sub_auth_id === config.sub &&
    row.agent_ref === config.agent &&
    row.caller_id === config.from &&
    row.connection_id === config.connection &&
    !!linkedParent(row)
  );
}
export type VoiceMonth = {
  reserved: number;
  seconds: number;
  usd: number;
  pending: number;
  missing: number;
  scored: number;
  average: number | null;
  stops: number;
};
export async function voiceMonth(org: string): Promise<VoiceMonth> {
  const { data, error } = await createAdminClient().rpc("voice_month", { org });
  if (error || !Number.isSafeInteger(data?.reserved))
    throw Error("Voice usage unavailable");
  return data;
}
export async function localPilotReady(org: string) {
  try {
    const config = bolnaConfig(org);
    if (!config?.enabled || process.env.BOLNA_PILOT_ENABLED !== "true")
      return false;
    const row = await setupFor(org);
    return Boolean(
      row &&
      paired(row, config) &&
      (await voiceMonth(org)).reserved < row.monthly_call_limit,
    );
  } catch {
    return false;
  }
}
export async function assertDispatchReady(
  org: string,
  config: Config,
  dispatch?: { attempt: string },
) {
  const row = await setupFor(org);
  if (
    !config.enabled ||
    process.env.BOLNA_PILOT_ENABLED !== "true" ||
    !row ||
    !paired(row, config) ||
    (await refresh(row)).calls_blocked
  )
    throw Error("Verification required");
  await checkLine(linkedParent(row), config);
  const current = await setupFor(org);
  if (!current || !paired(current, config)) throw Error("Pilot paused");
  if (!dispatch) {
    if ((await voiceMonth(org)).reserved >= current.monthly_call_limit)
      throw Error("Monthly limit");
    return;
  }
  if (!dispatch.attempt) throw Error("Missing attempt");
  const { data, error } = await createAdminClient().rpc("reserve_voice_pilot", {
    org,
    attempt: dispatch.attempt,
    dest: config.target,
    conn: config.connection,
    sub_id: config.sub,
    agent: config.agent,
    sender: config.from,
    style: current.script_style,
  });
  if (error || data !== true) throw Error("Call held for review");
  return current.script_style as "hindi" | "hinglish";
}
