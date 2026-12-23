import BuyerJourney from "@/components/leads/BuyerJourney";
import { localPilotReady, setupFor } from "@/lib/voice/tenant";
import { canQueueIndiaCall, bolnaConfig } from "@/lib/ai-calling/providers/bolna";
import { tenantRoute } from "@/lib/engagement/embedded";
import { availableTemplates } from "@/lib/engagement/workspace";
import { indianMobile } from "@/lib/engagement/phone";
import EngagementPanel, {type History} from "@/components/leads/EngagementPanel";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  randomUUID,
} from "node:crypto";

import {
  notFound,
  redirect,
} from "next/navigation";

import LeadDetailView from "@/components/leads/LeadDetailView";
import LeadDealConversionCard from "@/components/leads/LeadDealConversionCard";
import LeadAiCallDispatchCard from "@/components/leads/LeadAiCallDispatchCard";
import LeadAiCallHistoryCard from "@/components/leads/LeadAiCallHistoryCard";
import LeadAiQualificationCard from "@/components/leads/LeadAiQualificationCard";
import LeadOperationalOverview from "@/components/leads/LeadOperationalOverview";
import LeadInventoryMatchSuggestions from "@/components/leads/LeadInventoryMatchSuggestions";

import {
  requirePermissionAccess,
} from "@/lib/auth/access-control";

import {
  LEAD_FORM_PERMISSIONS,
} from "@/lib/leads/lead-form-contract";

import {
  buildLeadOperationalAccess,
  buildLeadOperationalDataAccess,
} from "@/lib/leads/lead-operational-access";

import {
  getLeadDetail,
} from "@/lib/leads/lead-detail-service";

import {
  getDealConversionEligibility,
} from "@/lib/dealos/deal-conversion-service";

import {
  getLeadAiQualification,
} from "@/lib/ai-calling/qualification-display-service";

import {
  getLeadOperationalContext,
} from "@/lib/leads/lead-operational-context-service";

import {
  getLeadInventoryMatchSuggestions,
} from "@/lib/inventory/lead-inventory-match-service";

import {
  getLeadInventoryMatchReviews,
} from "@/lib/inventory/lead-inventory-match-review-service";

import {
  createClient,
} from "@/lib/supabase/server";

import type {
  LeadDetailAccess,
  LeadDetailRecord,
} from "@/types/lead-detail";

export const dynamic = "force-dynamic";

type RawSearchParams = Record<
  string,
  string | string[] | undefined
>;

type LeadDetailPageProps = {
  params: Promise<{
    leadId: string;
  }>;

  searchParams: Promise<RawSearchParams>;
};

function getSingleValue(
  value: string | string[] | undefined,
): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }

  return value ?? "";
}

function hasPermission(
  permissionCodes: readonly string[],
  requiredPermission: string,
): boolean {
  const normalizedRequiredPermission =
    requiredPermission.trim().toLowerCase();

  return permissionCodes.some(
    (permissionCode) =>
      permissionCode.trim().toLowerCase() ===
      normalizedRequiredPermission,
  );
}

function hasAnyPermission(
  permissionCodes: readonly string[],
  requiredPermissions: readonly string[],
): boolean {
  return requiredPermissions.some(
    (requiredPermission) =>
      hasPermission(
        permissionCodes,
        requiredPermission,
      ),
  );
}

function buildLeadDetailAccess(
  permissionCodes: readonly string[],
  isOwner: boolean,
): LeadDetailAccess {
  const canViewActivities =
    isOwner ||
    hasAnyPermission(permissionCodes, [
      "lead_activities.view",
      "leads.activities.view",
      "activities.view",
    ]);

  const canViewStatusHistory =
    isOwner ||
    hasAnyPermission(permissionCodes, [
      "lead_status_history.view",
      "leads.status_history.view",
      "leads.view_history",
    ]);

  const canViewFollowUps =
    isOwner ||
    hasAnyPermission(permissionCodes, [
      "followups.view",
      "lead_followups.view",
      "leads.followups.view",
    ]);

  const canViewSiteVisits =
    isOwner ||
    hasAnyPermission(permissionCodes, [
      "site_visits.view",
      "leads.site_visits.view",
    ]);

  const canViewAiCalls =
    isOwner ||
    hasAnyPermission(permissionCodes, [
      "ai_calling.view",
      "ai_calling.view_all",
    ]);

  return {
    canViewActivities,
    canViewStatusHistory,
    canViewFollowUps,
    canViewSiteVisits,
    canViewAiCalls,

    viewActivities: canViewActivities,
    viewStatusHistory:
      canViewStatusHistory,
    viewFollowUps: canViewFollowUps,
    viewSiteVisits: canViewSiteVisits,

    activities: canViewActivities,
    statusHistory: canViewStatusHistory,
    followUps: canViewFollowUps,
    siteVisits: canViewSiteVisits,
  } as unknown as LeadDetailAccess;
}

function getSuccessMessage(
  searchParams: RawSearchParams,
): string | null {
  const wasCreated =
    getSingleValue(
      searchParams.created,
    ) === "1";

  const wasUpdated =
    getSingleValue(
      searchParams.updated,
    ) === "1";

  const statusWasUpdated =
    getSingleValue(
      searchParams.statusUpdated,
    ) === "1";

  const assignmentWasUpdated =
    getSingleValue(
      searchParams.assignmentUpdated,
    ) === "1";

  const assignmentWasRemoved =
    getSingleValue(
      searchParams.assignmentRemoved,
    ) === "1";

  const followUpWasCreated =
    getSingleValue(
      searchParams.followUpCreated,
    ) === "1";

  const followUpWasAssigned =
    getSingleValue(
      searchParams.followUpAssigned,
    ) === "1";

  const followUpWasEscalated =
    getSingleValue(
      searchParams.followUpEscalated,
    ) === "1";

  const followUpWasRescheduled =
    getSingleValue(
      searchParams.followUpRescheduled,
    ) === "1";

  const followUpWasCancelled =
      getSingleValue(
    searchParams.followUpCancelled,
      ) === "1";

  const followUpWasDeleted =
  getSingleValue(
    searchParams.followUpDeleted,
  ) === "1";

  const followUpSlaWasUpdated =
  getSingleValue(
    searchParams.followUpSlaUpdated,
  ) === "1";

  const followUpWasCompleted =
    getSingleValue(
      searchParams.followUpCompleted,
    ) === "1";

  if (wasCreated) {
    return "Lead created successfully.";
  }

  if (wasUpdated) {
    return "Lead updated successfully.";
  }

  if (statusWasUpdated) {
    return "Lead status updated successfully.";
  }

  if (assignmentWasUpdated) {
    return "Lead assigned successfully.";
  }

  if (assignmentWasRemoved) {
    return "Lead assignment removed successfully.";
  }

  if (followUpWasCreated) {
    return "Follow-up created successfully.";
  }

  if (followUpWasAssigned) {
    return "Follow-up assigned successfully.";
  }

  if (followUpWasEscalated) {
    return "Follow-up escalated successfully.";
  }

  if (followUpWasRescheduled) {
    return "Follow-up rescheduled successfully.";
  }

  if (followUpWasCancelled) {
  return "Follow-up cancelled successfully.";
  }

  if (followUpWasDeleted) {
  return "Follow-up deleted successfully.";
  }

  if (followUpSlaWasUpdated) {
  return "Follow-up SLA updated successfully.";
  }

  if (followUpWasCompleted) {
    return "Follow-up completed successfully.";
  }

  const inventoryMatchWasReviewed =
    getSingleValue(searchParams.matchReview) === "1";

  if (inventoryMatchWasReviewed) {
    const decision = getSingleValue(
      searchParams.matchReviewDecision,
    );

    return decision === "not_suitable"
      ? "Inventory suggestion marked not suitable."
      : "Inventory suggestion marked suitable.";
  }

  const inventoryMatchReviewError = getSingleValue(
    searchParams.matchReviewError,
  );

  if (inventoryMatchReviewError) {
    return getSingleValue(
      searchParams.matchReviewDecision,
    ) || "Inventory match review could not be saved.";
  }

    const siteVisitWasCreated =
    getSingleValue(
      searchParams.siteVisitCreated,
    ) === "1";

  const siteVisitWasAssigned =
    getSingleValue(
      searchParams.siteVisitAssigned,
    ) === "1";

  const siteVisitWasCheckedIn =
    getSingleValue(
      searchParams.siteVisitCheckedIn,
    ) === "1";

  const siteVisitWasCheckedOut =
    getSingleValue(
      searchParams.siteVisitCheckedOut,
    ) === "1";

  const siteVisitWasCompleted =
    getSingleValue(
      searchParams.siteVisitCompleted,
    ) === "1";

  const siteVisitWasCancelled =
    getSingleValue(
      searchParams.siteVisitCancelled,
    ) === "1";

      if (siteVisitWasCreated) {
    return "Site visit created successfully.";
  }

  if (siteVisitWasAssigned) {
    return "Site visit assigned successfully.";
  }

  if (siteVisitWasCheckedIn) {
    return "Site visit check-in recorded successfully.";
  }

  if (siteVisitWasCheckedOut) {
    return "Site visit check-out recorded successfully.";
  }

  if (siteVisitWasCompleted) {
    return "Site visit completed successfully.";
  }

  if (siteVisitWasCancelled) {
    return "Site visit cancelled successfully.";
  }

  return null;
}

function readMemberEmail(
  member: unknown,
): string | null {
  if (
    typeof member !== "object" ||
    member === null ||
    Array.isArray(member)
  ) {
    return null;
  }

  const email = (
    member as Record<string, unknown>
  ).email;

  if (typeof email !== "string") {
    return null;
  }

  const normalizedEmail = email.trim();

  return normalizedEmail || null;
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: LeadDetailPageProps) {
  const { leadId } = await params;

  const cleanLeadId =
    leadId.trim();

  if (!cleanLeadId) {
    notFound();
  }

  const { context, permissions } =
    await requirePermissionAccess({
      allOf: [
        LEAD_FORM_PERMISSIONS.view,
      ],

      loginRedirectTo:
        `/login?next=/dashboard/leads/${cleanLeadId}`,

      unauthorizedRedirectTo:
        "/unauthorized",
    });

  const organizationId =
    context.organization?.id;

  if (!organizationId) {
    redirect(
      "/auth-error?reason=organization_context_missing",
    );
  }

  const permissionCodes =
    permissions.codes ?? [];

  const isOwner = Boolean(
    context.membership?.isOwner,
  );

  const canEditLead =
    isOwner ||
    hasPermission(
      permissionCodes,
      LEAD_FORM_PERMISSIONS.update,
    );

  const canQueueAiCall =
    isOwner ||
    hasPermission(
      permissionCodes,
      "ai_calling.execute",
    );

  const canCreateDeal =
    isOwner ||
    (
      hasPermission(
        permissionCodes,
        "deals.view",
      ) &&
      hasPermission(
        permissionCodes,
        "deals.create",
      )
    );

  const canViewDeals =
    isOwner ||
    hasPermission(
      permissionCodes,
      "deals.view",
    );

  const canViewInventorySuggestions =
    isOwner || hasPermission(
      permissionCodes,
      "inventory.view",
    );

  const canReviewInventorySuggestions =
    canViewInventorySuggestions &&
    (
      isOwner || hasPermission(
        permissionCodes,
        "inventory.match_review",
      )
    );

  const detailAccess =
    buildLeadDetailAccess(
      permissionCodes,
      isOwner,
    );

  const operationalDataAccess =
    buildLeadOperationalDataAccess({
      permissionCodes,
      isOwner,
    });

  const supabase =
    await createClient();

  const {
    data: authData,
    error: authError,
  } = await supabase.auth.getUser();

  if (
    authError ||
    !authData.user
  ) {
    redirect(
      `/login?next=/dashboard/leads/${cleanLeadId}`,
    );
  }

  const loadLeadDetail =
    getLeadDetail as unknown as (
      organizationId: string,
      leadId: string,
      access: LeadDetailAccess,
    ) => Promise<LeadDetailRecord | null>;

  const [
  lead,
  operationalContext,
  aiQualification,
  dealConversionEligibility,
] = await Promise.all([
    loadLeadDetail(
      organizationId,
      cleanLeadId,
      detailAccess,
    ),

    getLeadOperationalContext(
      organizationId,
      cleanLeadId,
      operationalDataAccess,
    ),

    getLeadAiQualification(
      organizationId,
      cleanLeadId,
    ),

    canCreateDeal
      ? getDealConversionEligibility(
          cleanLeadId,
        )
      : Promise.resolve({
          isEligible: false,
          message:
            "You do not have permission to create deals for this workspace.",
        }),
  ]);

  if (
    !lead ||
    !operationalContext
  ) {
    notFound();
  }

  const inventorySuggestions =
    canViewInventorySuggestions
      ? await getLeadInventoryMatchSuggestions(
          organizationId,
          lead,
        )
      : [];

  const hasInventoryMatchRequirements = Boolean(
    lead.preferredProject?.trim() ||
    lead.preferredLocation?.trim() ||
    lead.preferredCity?.trim() ||
    lead.propertyType?.trim() ||
    lead.bedrooms !== null ||
    lead.budgetMin !== null ||
    lead.budgetMax !== null,
  );

  const inventoryMatchReviews =
    canViewInventorySuggestions && inventorySuggestions.length > 0
      ? await getLeadInventoryMatchReviews(
          organizationId,
          cleanLeadId,
        )
      : [];

  const operationalAccess =
    buildLeadOperationalAccess({
      permissionCodes,
      isOwner,

      currentUserId:
        authData.user.id,

      currentAssignment:
        operationalContext.currentAssignment,
    });

  const activeAssignment =
    operationalContext.currentAssignment;

  const activeAssignmentMember =
    activeAssignment
      ? operationalContext.members.find(
          (member) =>
            member.userId ===
            activeAssignment.assignedUserId,
        ) ?? null
      : null;

  const activeAssignmentAgent =
    activeAssignment
      ? operationalContext.agents.find(
          (agent) =>
            agent.profileId ===
            activeAssignment.agentProfileId,
        ) ?? null
      : null;

  const activeAssignmentTeam =
    activeAssignment?.teamId
      ? operationalContext.teams.find(
          (team) =>
            team.id ===
            activeAssignment.teamId,
        ) ?? null
      : null;

    const assignmentEmail =
    readMemberEmail(
      activeAssignmentMember,
    );

  const activeAssignmentEmail =
    assignmentEmail ??
    (
      activeAssignment?.assignedUserId ===
      authData.user.id
        ? authData.user.email ?? null
        : null
    );

  const leadDetailAssignment =
    activeAssignment
      ? {
          assignedToName:
            activeAssignmentMember
              ?.displayName ??
            activeAssignmentAgent
              ?.displayName ??
            activeAssignment
              .assignedUserId,

          assignedToEmail:
            activeAssignmentEmail,

          agentEmail:
            activeAssignmentEmail,

          teamName:
            activeAssignmentTeam?.name ??
            null,

          teamCode:
            activeAssignmentTeam?.code ??
            null,

          status:
            activeAssignment.status,

          assignmentStatus:
            activeAssignment.status,

          assignedAt:
            activeAssignment.assignedAt,
        }
      : null;

  const resolvedSearchParams =
    await searchParams;

  const successMessage =
    getSuccessMessage(
      resolvedSearchParams,
    );

  const voiceEnabled = isOwner && canQueueIndiaCall(organizationId,lead.phone) && await localPilotReady(organizationId) && !lead.doNotCall && lead.consentStatus !== "withdrawn";
  const templates = isOwner && !lead.doNotWhatsapp && lead.consentStatus === "granted"
    ? await availableTemplates(organizationId,indianMobile(lead.whatsappNumber)).catch(()=>[]) : [];
  const enrolled = isOwner && context.membership?.organizationId===organizationId &&
    Boolean(await setupFor(organizationId).catch(()=>null));
  const hasChannels = isOwner && Boolean(enrolled || await tenantRoute(organizationId).catch(()=>null) || bolnaConfig(organizationId));
  let history: History[] | null = null;
  if (hasChannels) {
    try {
      const recent = await createAdminClient().from("engagement_messages")
        .select("id,channel,state,template,body,created_at")
        .eq("organization_id",organizationId).eq("lead_id",lead.id)
        .order("created_at",{ascending:false}).limit(15);
      if (!recent.error) history = recent.data;
    } catch { history = null; }
  }

  return (
    <div className="space-y-8">
      <BuyerJourney lead={lead} org={organizationId} access={detailAccess} deals={canViewDeals} financial={isOwner && context.membership?.organizationId===organizationId}/>
      <LeadDetailView
        lead={lead}
        access={detailAccess}
        canEditLead={canEditLead}
        successMessage={successMessage}
        dealListHref={
          canViewDeals
            ? `/dashboard/deals?leadId=${encodeURIComponent(lead.id)}`
            : null
        }
        currentAssignment={
          leadDetailAssignment
        }
      />

      <LeadDealConversionCard
        leadId={lead.id}
        siteVisits={lead.siteVisits}
        canCreateDeal={canCreateDeal}
        isEligibleForConversion={
          dealConversionEligibility.isEligible
        }
        eligibilityMessage={
          dealConversionEligibility.message
        }
      />

      <LeadAiQualificationCard
        qualification={aiQualification}
      />

      {canViewInventorySuggestions ? (
        <LeadInventoryMatchSuggestions
          leadId={lead.id}
          suggestions={inventorySuggestions}
          hasRequirements={hasInventoryMatchRequirements}
          reviews={inventoryMatchReviews}
          canReview={canReviewInventorySuggestions}
        />
      ) : null}

      {detailAccess.canViewAiCalls ? (
        <LeadAiCallHistoryCard
          calls={lead.aiCalls}
        />
      ) : null}

      {hasChannels && <EngagementPanel leadId={lead.id} requestId={randomUUID()} history={history}
        canBlockVoice={enrolled && !lead.doNotCall && !!indianMobile(lead.phone)} voice={Boolean(bolnaConfig(organizationId))} org={organizationId} templates={templates} />}
      {voiceEnabled ? <LeadAiCallDispatchCard
        leadId={lead.id}
        requestToken={randomUUID()}
        canQueueAiCall={canQueueAiCall}
        hasCallablePhone={Boolean(
          lead.normalizedPhone?.trim() ||
          lead.phone?.trim(),
        )}
      /> : null}

      <LeadOperationalOverview
        context={operationalContext}
        access={operationalAccess}
      />
    </div>
  );
}
