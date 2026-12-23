"use server";
import { tenantRoute } from "@/lib/engagement/embedded";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  owner,
  uuid,
  channel,
  testPermit,
  waPage,
} from "@/lib/engagement/workspace";
import {
  testSandbox,
  fetchTemplates,
  validName,
  validLanguage,
  verifyNumber,
} from "@/lib/engagement/whatsapp";

async function update(org: string, actor: string, form: FormData) {
  const db = createAdminClient();
  const get = (key: string) => String(form.get(key) ?? "").trim();
  const id = get("id"),
    task = get("task");
  const now = new Date().toISOString();
  if (task === "review" && uuid.test(id)) {
    const item = await db
      .from("engagement_messages")
      .select("phone,created_at")
      .eq("organization_id", org)
      .eq("channel", "whatsapp")
      .eq("id", id)
      .single();
    if (item.error) throw Error();
    const result = await db
      .from("engagement_messages")
      .update({ wa_reviewed_at: now })
      .eq("organization_id", org)
      .eq("channel", "whatsapp")
      .eq("phone", item.data.phone)
      .lte("created_at", item.data.created_at)
      .is("wa_reviewed_at", null)
      .in("state", ["reply", "stop"]);
    if (result.error) throw Error();
    return "reviewed";
  }
  if (task === "draft") {
    const name = get("name"),
      language = get("language"),
      body = get("body");
    if (
      !validName(name) ||
      !validLanguage(language) ||
      !body ||
      body.length > 1024
    )
      return "invalid";
    const drafts = db.from("whatsapp_templates");
    if (id && !uuid.test(id)) return "invalid";
    const result = id
      ? await drafts
          .update({ body, updated_at: now })
          .eq("organization_id", org)
          .eq("source", "draft")
          .eq("id", id)
          .eq("name", name)
          .eq("language", language)
          .eq("updated_at", get("version"))
          .select("id")
          .single()
      : await drafts.insert({
          organization_id: org,
          source: "draft",
          state: "draft",
          name,
          language,
          body,
          updated_at: now,
        });
    if (result.error?.code === "23505" || result.error?.code === "PGRST116")
      return "conflict";
    if (result.error) throw Error();
    return "draft";
  }
  if (task === "discard" && uuid.test(id)) {
    const result = await db
      .from("whatsapp_templates")
      .delete()
      .eq("organization_id", org)
      .eq("source", "draft")
      .eq("id", id)
      .eq("updated_at", get("version"))
      .select("id")
      .single();
    if (result.error) throw Error();
    return "discarded";
  }
  const status = await channel(org);
  const r = await tenantRoute(org);
  if (task === "sandbox") {
    const grant = await testPermit(org, actor, status);
    if (
      !grant ||
      grant.id !== id ||
      !uuid.test(id) ||
      !status.account ||
      !r ||
      get("confirm") !== "yes"
    )
      return "blocked";
    let claimed = false;
    try {
      const response = await testSandbox(
        org,
        status.account.display_number,
        get("credential"),
        id,
        async () => {
          const claim = await db.rpc("reserve_whatsapp_test", {
            org,
            actor,
            account: r.waba,
            sender: r.sender,
            permit: id,
          });
          if (claim.error || !claim.data || claim.data !== grant.phone)
            return null;
          claimed = true;
          return claim.data;
        },
      );
      if (typeof response === "string") return response;
      const receipt = await db.rpc("record_india_whatsapp_event", {
        org,
        dest: response.number,
        message_id: response.id,
        new_state: "accepted",
        content: null,
        correlation: id,
      });
      return receipt.error ? "review" : "accepted";
    } catch {
      return claimed ? "review" : "blocked";
    }
  }
  if (task === "request" && !status.account) {
    const number = get("number").replace(/[ ()-]/g, "");
    if (!/^\+[1-9]\d{7,14}$/.test(number) || get("confirm") !== "yes")
      return "invalid";
    const saved = await db.from("whatsapp_requests").upsert(
      {
        organization_id: org,
        requested_number: number,
        requested_by: actor,
        requested_at: now,
      },
      { onConflict: "organization_id" },
    );
    if (saved.error) throw Error();
    return "requested";
  }
  if (
    task === "connect" &&
    status.canConnect &&
    r?.number &&
    r.token &&
    get("confirm") === "yes"
  ) {
    const claim = await db
      .from("whatsapp_requests")
      .select("requested_number")
      .eq("organization_id", org)
      .eq("requested_by", actor)
      .single();
    if (claim.error || claim.data.requested_number !== r.number)
      return "number";
    await verifyNumber(r, r.number);
    const linked = await db.from("whatsapp_accounts").insert({
      organization_id: org,
      waba_id: r.waba,
      sender_id: r.sender,
      display_number: r.number,
      sandbox: r.sandbox,
    });
    if (linked.error) throw Error();
    return "connected";
  }
  if (task === "pause" && status.account) {
    const paused = await db
      .from("whatsapp_accounts")
      .update({ send_enabled: false })
      .eq("organization_id", org)
      .select("organization_id")
      .single();
    if (paused.error) throw Error();
    return "paused";
  }
  if (!status.paired || !r || !status.account || !status.canSync)
    return "pending";
  if (task === "sync" || task === "enable") {
    await verifyNumber(r, status.account.display_number);
    const items = await fetchTemplates(r);
    const saved = await db.rpc("sync_workspace_whatsapp", {
      org,
      account: r.waba,
      sender: r.sender,
      items,
    });
    if (saved.error) throw Error();
    if (task === "sync") return "synced";
    if (
      !status.canEnable ||
      get("confirm") !== "yes" ||
      get("sender") !== r.sender ||
      !items.some((t) => t.state === "approved")
    )
      return "pending";
    const result = await db
      .from("whatsapp_accounts")
      .update({ send_enabled: true })
      .eq("organization_id", org)
      .eq("sender_id", r.sender)
      .eq("waba_id", r.waba)
      .eq("enabled", true)
      .select("organization_id")
      .single();
    if (result.error) throw Error();
    return "enabled";
  }
  return "invalid";
}
export async function manageWhatsApp(form: FormData) {
  const { org, actor } = await owner();
  if (form.get("org") !== org) redirect("/unauthorized");
  const result = await update(org, actor, form).catch(() => "error");
  revalidatePath("/dashboard/channels", "layout");
  const view = ["draft", "discard", "sync"].includes(String(form.get("task")))
    ? "templates"
    : form.get("task") === "review" ||
        result === "accepted" ||
        result === "review"
      ? "inbox"
      : "number";
  redirect(waPage + "?view=" + view + "&notice=" + result);
}
