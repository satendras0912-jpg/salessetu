import 'server-only';
import { createHmac } from 'node:crypto';
import { sanitizeAttribution, type ConsultationInput } from '@/lib/consultation/contract';

const CAPTURE_ROUTE = 'kavyarpit-web';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const submissionUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const nilUuid = '00000000-0000-0000-0000-000000000000';

/**
 * Server-only mapping to the verified SalesSetu lead_capture_intake schema.
 * The browser never chooses organization_id, capture route, source, or campaign.
 * This function prepares data only: it does not contact a webhook.
 */
export function buildConsultationPayload(input: ConsultationInput) {
  const { landing_page, ...utm } = sanitizeAttribution(input);
  return {
    route_key: CAPTURE_ROUTE,
    full_name: input.name.trim(),
    phone: '+91' + input.phone.replace(/\D/g, '').slice(-10),
    preferred_project: input.project,
    preferred_location: input.location,
    source: 'kavyarpit_buyer_consultation',
    campaign_name: 'Kavyarpit Buyer Consultation',
    ...utm,
    ...(landing_page ? { landing_page_url: landing_page } : {}),
    metadata: {
      consent: true,
      budget: input.budget,
      configuration: input.configuration,
      purchase_timeline: input.timeline,
      site_visit_interest: input.siteVisit,
    },
  };
}

/**
 * Proposed idempotency contract for the future verified webhook integration.
 * A per-form UUIDv4 is stable across retries; the HMAC binds it to this route
 * and the normalized phone, without exposing the phone or signing secret.
 * Only a trusted server may supply the secret. No browser-supplied key is trusted.
 */
export function buildIdempotentConsultationPayload(
  input: ConsultationInput,
  submissionId: string,
  dedupeSecret: string,
) {
  if (!submissionUuid.test(submissionId)) throw new Error('Invalid submission identifier');
  if (typeof dedupeSecret !== 'string' || dedupeSecret.length < 32) throw new Error('Idempotency configuration missing');
  const payload = buildConsultationPayload(input);
  if (!/^\+91[6-9]\d{9}$/.test(payload.phone)) throw new Error('Invalid mobile number');
  const idempotency_key = createHmac('sha256', dedupeSecret)
    .update(['consultation-v1', payload.route_key, payload.phone, submissionId.toLowerCase()].join(':'))
    .digest('hex');
  return { ...payload, idempotency_key };
}

/**
 * Database ingest RPC returns intake_id, status, lead_id and duplicate.
 * Treat 2xx, queue receipt, duplicate-only notice and a null/missing lead_id
 * as *unconfirmed*. A trusted webhook must pass through a post-commit RPC
 * receipt; the receipt shape alone does not prove provenance or tenant routing.
 */
export function isConfirmedSavedLeadReceipt(httpStatus: number, value: unknown): boolean {
  if (!Number.isInteger(httpStatus) || httpStatus < 200 || httpStatus >= 300) return false;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const receipt = value as Record<string, unknown>;
  const validId = (id: unknown) => typeof id === 'string' && uuid.test(id) && id.toLowerCase() !== nilUuid;
  if (receipt.status !== 'processed' || !validId(receipt.intake_id) || !validId(receipt.lead_id)) return false;
  if (typeof receipt.duplicate !== 'boolean') return false;
  if (receipt.route_key !== undefined && receipt.route_key !== CAPTURE_ROUTE) return false;
  return true;
}

type TestReceipt = { status: 'processed'; lead_id: string; intake_id: string; duplicate: boolean };
export type ConsultationDeliveryResult =
  | { status: 'disabled' | 'failed' }
  | { status: 'accepted'; receipt: TestReceipt };

export async function submitConsultation(input: ConsultationInput): Promise<ConsultationDeliveryResult> {
  // This branch can send one synthetic enquiry per QA run. Other environments
  // and other form inputs retain the existing disabled behavior.
  const env = process.env;
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'test/consultation-preview-n8n-qa' ||
      input.name.trim() !== 'Kavyarpit QA Buyer' || input.phone.trim() !== '9999000000' ||
      !env.KR_QA_N8N_URL || !env.KR_QA_WEBHOOK_KEY || env.KR_QA_WEBHOOK_KEY.length < 32 ||
      !env.KR_QA_DEDUPE_KEY || env.KR_QA_DEDUPE_KEY.length < 32 ||
      !submissionUuid.test(env.KR_QA_RUN_ID || '')) return { status: 'disabled' };
  try {
    const url = new URL(env.KR_QA_N8N_URL);
    const localCi = !env.VERCEL && env.CI === 'true' && url.origin === 'http://127.0.0.1:5679';
    if ((!localCi && url.protocol !== 'https:') || url.username || url.password ||
        url.search || url.hash || url.pathname !== '/webhook/kavyarpit-consultation-staging-qa') {
      return { status: 'disabled' };
    }
    // Use the validated form selections. Omit free-text attribution from QA traffic.
    const payload = buildIdempotentConsultationPayload({
      name: 'Kavyarpit QA Buyer', phone: '9999000000', project: input.project, location: input.location,
      budget: input.budget, configuration: input.configuration, timeline: input.timeline,
      siteVisit: input.siteVisit, consent: true, website: '',
    }, env.KR_QA_RUN_ID!, env.KR_QA_DEDUPE_KEY);
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(9000),
      headers: { 'Content-Type': 'application/json', 'X-Kavyarpit-QA-Key': env.KR_QA_WEBHOOK_KEY },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return { status: 'failed' };
    const receipt = await response.json();
    if (!isConfirmedSavedLeadReceipt(response.status, receipt)) return { status: 'failed' };
    return { status: 'accepted', receipt: { status: 'processed', lead_id: receipt.lead_id,
      intake_id: receipt.intake_id, duplicate: receipt.duplicate } };
  } catch {
    return { status: 'failed' };
  }
}
