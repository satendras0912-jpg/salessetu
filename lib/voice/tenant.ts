import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { bolnaConfig } from "../ai-calling/providers/bolna";
import { checkAccount, checkLine, parentConfig } from "./vobiz";

export async function setupFor(org: string) {
  const result = await createAdminClient()
    .from("tenant_voice_setup")
    .select(
      "organization_id,legal_name,entity_type,phase,prepared_by,parent_auth_id,sub_auth_id,kyc_state,calls_blocked,checked_at,agent_ref,caller_id,connection_id,pilot_authorized",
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
      ...(status.calls_blocked ? { pilot_authorized: false } : {}),
    })
    .eq("organization_id", row.organization_id)
    .eq("enabled", true)
    .eq("parent_auth_id", p.id)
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
    row.kyc_state === "verified" &&
    row.calls_blocked === false &&
    row.sub_auth_id === config.sub &&
    row.agent_ref === config.agent &&
    row.caller_id === config.from &&
    row.connection_id === config.connection &&
    !!linkedParent(row)
  );
}
export async function localPilotReady(org: string) {
  try {
    const config = bolnaConfig(org);
    return Boolean(
      config?.enabled &&
      process.env.BOLNA_PILOT_ENABLED === "true" &&
      paired(await setupFor(org), config),
    );
  } catch {
    return false;
  }
}
export async function assertDispatchReady(org: string, config: Config) {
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
  if (!paired(await setupFor(org), config)) throw Error("Pilot paused");
}
