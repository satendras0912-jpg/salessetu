"use server";
import { revalidatePath } from "next/cache";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { indianMobile } from "@/lib/engagement/phone";
import { sendFollowup } from "@/lib/engagement/whatsapp";
import { approvedSelection, waPage } from "@/lib/engagement/workspace";
import { syncQualification } from "@/lib/engagement/sync";

export async function engagementAction(previous: string, form: FormData) {
  const { context } = await requirePermissionAccess({ allOf: ["leads.view"] });
  const org = context.organization?.id;
  const buyer = String(form.get("leadId"));
  const requestId = String(form.get("requestId"));
  const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  if (
    !org ||
    form.get("org") !== org ||
    !context.membership?.isOwner ||
    context.membership.organizationId !== org ||
    !uuid.test(buyer) ||
    !uuid.test(requestId)
  )
    return "Workspace owner access required.";
  const client = await createClient();
  const lead = await client
    .from("leads")
    .select("id,phone,whatsapp_number,do_not_whatsapp")
    .eq("organization_id", org)
    .eq("id", buyer)
    .is("deleted_at", null)
    .single();
  if (lead.error || !lead.data) return "Buyer unavailable.";
  try {
    if(form.get("action")==="stopVoice"){
      const dest=indianMobile(lead.data.phone);
      if(!dest||form.get("confirmStop")!=="yes")return "Check the number and confirm the request.";
      const {data,error}=await createAdminClient().rpc("stop_voice_contact",{org,actor:context.user.id,buyer,dest});
      return !error&&data===true?"AI-call consent withdrawn. Number blocked.":"Unable to confirm the block. Pause calling and check the lead.";
    }
    if (form.get("action") === "sync")
      return await syncQualification(org, buyer);

    const phone = indianMobile(lead.data.whatsapp_number);
    const proof = String(form.get("proof") ?? "").trim();
    if (
      form.get("action") !== "send" ||
      !phone ||
      lead.data.do_not_whatsapp ||
      form.get("confirm") !== "yes" ||
      proof.length < 10 ||
      proof.length > 300
    )
      return "Check the pilot number, template setup and WhatsApp permission.";
    const approved = await approvedSelection(
      org,
      phone,
      String(form.get("template")),
    ).catch(() => null);
    if (!approved)
      return "No message sent. Refresh the sender and approved templates in WhatsApp settings.";
    const { route, selected } = approved;
    const admin = createAdminClient();
    const reserved = await admin.rpc("reserve_workspace_whatsapp", {
      org,
      buyer,
      dest: phone,
      account: route.waba,
      sender: route.sender,
      template_id: selected.id,
      expected_body: selected.body,
      request_id: requestId,
      actor: context.user.id,
      evidence: proof,
    });
    if (reserved.error || reserved.data !== true)
      return "No message sent. Check consent, exclusions, recent contact and pilot hours (9 am to 7 pm IST).";
    const id = await sendFollowup(org, phone, requestId, selected,route);
    const saved = await admin.rpc("record_india_whatsapp_event", {
      org,
      dest: phone,
      message_id: id,
      new_state: "accepted",
      content: null,
      correlation: requestId,
    });
    if (saved.error) throw new Error("Review provider receipt");
    return "Meta accepted the request. Check the timeline for delivery.";
  } catch {
    return "Result needs review. Check the original provider record before any further contact.";
  } finally {
    revalidatePath("/dashboard/leads/" + buyer);
    revalidatePath(waPage);
  }
}
