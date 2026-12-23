import "server-only";
import { tenantRoute } from "./embedded";
import { redirect } from "next/navigation";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  canSendTo,
  fetchTemplates,
  verifyNumber,
  workspaceRoute,
  whatsappConfig,
} from "./whatsapp";

export const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export const waPage = "/dashboard/channels/whatsapp";
export async function owner() {
  const { context } = await requirePermissionAccess({
    allOf: ["dashboard.view", "leads.view"],
  });
  if (
    !context.organization ||
    !context.membership?.isOwner ||
    context.membership.organizationId !== context.organization.id
  )
    redirect("/unauthorized");
  return {
    org: context.organization.id,
    actor: context.user.id,
    name: context.organization.name,
  };
}
export async function channel(org: string) {
  const route = await tenantRoute(org);
  const { data, error } = await createAdminClient()
    .from("whatsapp_accounts")
    .select(
      "waba_id,sender_id,display_number,sandbox,enabled,send_enabled,synced_at",
    )
    .eq("organization_id", org)
    .maybeSingle();
  if (error) throw Error("Channel unavailable");
  const paired = !!(
    data?.enabled &&
    route &&
    data.waba_id === route.waba &&
    data.sender_id === route.sender &&
    data.sandbox === route.sandbox &&
    (!route.number || route.number === data.display_number)
  );
  return {
    account: data,
    paired,
    active: !!(paired && data?.send_enabled && whatsappConfig(org, route)),
    canSync: !!(paired && route?.token),
    canEnable: !!(paired && data?.synced_at && whatsappConfig(org, route)),
    canConnect: !!(!data && route?.number && route.token),
  };
}
export async function availableTemplates(org: string, phone: string | null) {
  if (!canSendTo(org, phone, await tenantRoute(org))) return [];
  const status = await channel(org);
  if (!status.active) return [];
  const { data, error } = await createAdminClient()
    .from("whatsapp_templates")
    .select("id,name,language,body,updated_at")
    .eq("organization_id", org)
    .eq("source", "meta")
    .eq("state", "approved")
    .order("name")
    .order("language");
  if (error) throw Error("Templates unavailable");
  return data;
}
export async function approvedSelection(
  org: string,
  phone: string | null,
  selection: string,
) {
  const route = whatsappConfig(org, await tenantRoute(org));
  if (!phone || !route || !canSendTo(org, phone, route)) return null;
  const selected = (await availableTemplates(org, phone)).find(
    (t) => t.id + "@" + t.updated_at === selection,
  );
  const { account, active } = await channel(org);
  if (!selected || !active || !account) return null;
  await verifyNumber(route, account.display_number);
  const matches = await fetchTemplates(route, selected.name);
  if (
    !matches.some(
      (t) =>
        t.name === selected.name &&
        t.language === selected.language &&
        t.state === "approved" &&
        t.body === selected.body,
    )
  )
    return null;
  return { route, selected };
}

export async function testPermit(
  org: string,
  actor: string,
  status: Awaited<ReturnType<typeof channel>>,
) {
  const a = status.account;
  if (
    !status.paired ||
    !a?.sandbox ||
    a.send_enabled ||
    workspaceRoute(org)?.enabled !== false
  )
    return null;
  const db = createAdminClient();
  const permit = await db
    .from("whatsapp_test_permits")
    .select("id,inbound_id,expires_at")
    .eq("organization_id", org)
    .eq("actor_id", actor)
    .eq("sender_id", a.sender_id)
    .eq("waba_id", a.waba_id)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (permit.error || !permit.data) return null;
  const { id, inbound_id, expires_at } = permit.data;
  const messages = await db
    .from("engagement_messages")
    .select("id,phone,state")
    .eq("organization_id", org)
    .eq("channel", "whatsapp")
    .in("id", [id, inbound_id]);
  if (messages.error || messages.data.length !== 1) return null;
  const reply = messages.data[0];
  if (reply.id !== inbound_id || reply.state !== "reply") return null;
  return { id, expires_at, phone: reply.phone };
}
