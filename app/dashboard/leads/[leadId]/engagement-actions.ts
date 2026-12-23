"use server";
import { revalidatePath } from "next/cache";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { indianMobile } from "@/lib/engagement/phone";
import { sendFollowup, whatsappConfig } from "@/lib/engagement/whatsapp";
import { syncQualification } from "@/lib/engagement/sync";

export async function engagementAction(previous: string, form: FormData) {
  const {context} = await requirePermissionAccess({allOf:["leads.view"]});
  const org = context.organization?.id;
  const buyer = String(form.get("leadId"));
  const requestId = String(form.get("requestId"));
  const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  if (!org || !context.membership?.isOwner || !uuid.test(buyer) || !uuid.test(requestId))
    return "Workspace owner access required.";
  const client = await createClient();
  const lead = await client.from("leads").select("id,whatsapp_number,do_not_whatsapp")
    .eq("organization_id",org).eq("id",buyer).is("deleted_at",null).single();
  if (lead.error || !lead.data) return "Buyer unavailable.";
  try {
    if (form.get("action")==="sync") return await syncQualification(org,buyer);
    const config = whatsappConfig(org);
    const phone = indianMobile(lead.data.whatsapp_number);
    const proof = String(form.get("proof") ?? "").trim();
    if (form.get("action")!=="send" || !config || phone !== config.target || lead.data.do_not_whatsapp ||
        form.get("confirm")!=="yes" || proof.length<10 || proof.length>300)
      return "Check the pilot number, template setup and WhatsApp permission.";
    const admin = createAdminClient();
    const reserved = await admin.rpc("reserve_india_contact",{
      org,buyer,dest:phone,medium:"whatsapp",request_id:requestId,actor:context.user.id,
      template_name:config.name,evidence:proof,
    });
    if (reserved.error || reserved.data!==true) return "No message sent. Check consent, exclusions, recent contact and pilot hours (9 am to 7 pm IST).";
    const id = await sendFollowup(org,phone,requestId);
    const saved = await admin.rpc("record_india_whatsapp_event",{
      org,dest:phone,message_id:id,new_state:"accepted",content:null,correlation:requestId,
    });
    if (saved.error) throw new Error("Review provider receipt");
    return "Meta accepted the request. Check the timeline for delivery.";
  } catch {
    return "Result needs review. Check the original provider record before any further contact.";
  } finally {
    revalidatePath("/dashboard/leads/"+buyer);
  }
}
