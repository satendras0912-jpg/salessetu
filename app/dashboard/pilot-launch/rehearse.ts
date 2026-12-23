"use server";
import { pilotSetup } from "./readiness";
import { GEO_TAG_LABELS, isGeoTag } from "@/lib/geo/geo-tag-contract";
import { indianMobile } from "@/lib/engagement/phone";

export type Receipt =
  | { error: string }
  | { id: string; org: string; location: string; advisor: string; due: string };

export async function rehearse(
  previous: Receipt | null,
  form: FormData,
): Promise<Receipt> {
  const state = await pilotSetup();
  const area = String(form.get("area") ?? "");
  if (state.org !== form.get("workspace") || !isGeoTag(area))
    return { error: "Workspace or area changed. Refresh and try again." };
  const route = state.routes.find((q) => q.geoTag === area);
  if (!route?.assignmentAgentUserId || !state.units)
    return {
      error: "Check live setup signals and select an active manual route.",
    };
  // Disposable in-memory records only. No production intake, CRM mutation or provider.
  const id = crypto.randomUUID();
  const enquiry = {
    id,
    org: state.org,
    area,
    phone: "9000000000",
    callbackAllowed: false,
  };
  if (!indianMobile(enquiry.phone))
    return { error: "Practice validation failed." };
  const assignment = {
    enquiryId: enquiry.id,
    advisor: route.assignmentAgentUserId,
  };
  const review = {
    ...assignment,
    due: new Date(Date.now() + 3600000).toISOString(),
  };
  return {
    id,
    org: enquiry.org,
    location: GEO_TAG_LABELS[area],
    advisor: route.assignmentAgentName || "Configured advisor",
    due: review.due,
  };
}
