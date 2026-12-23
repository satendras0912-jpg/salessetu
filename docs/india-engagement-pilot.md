# India qualification and follow-up pilot

This branch changes the dispatch HTTP entry point to an opt-in Bolna pilot. It will no longer dispatch legacy Bland jobs. The legacy adapter and webhook remain for existing history and callbacks. Keep both existing schedulers off. Review outstanding jobs separately. No phone number, account, consent or live traffic is provisioned by the migration.

## Before staging

1. Use an isolated test workspace and synthetic buyer. Review the new migration against deployed schemas. Verify grants and tenant read boundaries using two separate users and a service role. Apply the migration in staging first. Confirm the owner can see Calls & WhatsApp and ordinary users cannot access the owner inbox.
2. Store all settings server-side per deployment. Set ENGAGEMENT_ORG_ID to the WhatsApp workspace UUID. Voice uses its own per-workspace routes. Never expose these settings in NEXT_PUBLIC variables. Use a dedicated business sender and one consenting internal phone. Keep both enable flags false until a controlled test is approved.
3. Confirm provider onboarding, applicable carrier notification and commercial calling requirements, permitted hours, consent provenance, data processing terms, provider retention, costs and spend caps. The 09:00–19:00 IST window and one reservation per channel per rolling day are pilot limits. They do not determine legal eligibility.

## Vobiz and Bolna

1. Enrol only an approved, active organization by adding one service-only tenant_voice_setup row with organization_id, legal_name, entity_type and enabled=true. Use a private deployment operation. Keep identifiers, credentials and customer information out of source control. Confirm the business profile of the Vobiz parent and check its KYC and sub-account permissions. Set VOBIZ_AUTH_ID, VOBIZ_AUTH_TOKEN and a dedicated VOICE_ENCRYPTION_KEY (32 random bytes in 64 hexadecimal characters) as sensitive server secrets. Keep a protected key backup. Never rotate without rewrapping existing sealed tokens.
2. The owner confirms the business in Calls & WhatsApp and separately consents to sharing the registered name, type and account email. This creates one [customer sub-account](https://www.vobiz.ai/docs/sub-accounts/kyc/overview). An interrupted create stays locked. Reconcile against Vobiz by workspace, name, parent and owner before any manual recovery. Recover the existing account or rotate the sub-account token there if needed. Never retry an ambiguous creation. The stored v1 envelope contains base64 of a 12-byte nonce, AES-256-GCM ciphertext and 16-byte tag. The authenticated data is the UTF-8 string organization_id:parent_auth_id:sub_auth_id. Restrict any credential handling to an authorized operator in a secure environment.
3. The owner completes documents at Vobiz and refreshes status after returning. A return URL cannot approve a workspace. Review missing or inconsistent provider fields with Vobiz. Only after separate purchase authorization, obtain an approved Indian line owned by the customer sub-account. Verify that [Bolna](https://www.bolna.ai/integrations/vobiz) accepts that sub-account and associates its number with the dedicated agent. Main-account interoperability alone does not verify sub-account support. If the integration or API evidence is unavailable, keep calling off.
4. BOLNA_TENANTS_JSON maps organization UUIDs to objects with sub (Vobiz SA_ ID), agent (Bolna agent ID), from (owned +91 number), token (Bolna key) and enabled (false). Server-side only. The owner can now verify the number against both inventories. Pairing creates an inactive CRM connection. Add its exact connection UUID as connection and one consenting internal mobile in E.164 as target. Keep the route for result and opt-out reconciliation even when disabled. No single-workspace voice fallback exists.
5. Before a separately approved test, review KYC again, confirm recording off, activate just the bound connection, one qualification schema and one matching script. The service operator authorizes only this row via pilot_authorized=true. Set enabled=true for this route, AI_CALL_DISPATCH_SECRET for the worker and BOLNA_PILOT_ENABLED=true for the approved window only. The owner can pause in Calls & WhatsApp. Pause blocks future dispatch and cannot recall a request already accepted by the provider. A failed remote verification removes pilot authorization. After any failed or partial test, reconcile with both providers before resuming.

The provider-side agent controls duration, recording, retention, language and script. The API sends the destination, caller, agent ID, language and an opaque attempt reference. Check the displayed caller ID on the test handset.

### Agent prompt for review

Replace the bracketed business name in the agent before testing.

> नमस्ते, मैं [व्यवसाय] की AI सहायक हूँ। आपने प्रॉपर्टी के बारे में जानकारी माँगी थी। क्या अभी एक मिनट बात कर सकते हैं?
>
> Pause after every question. Switch between Hindi and English as requested. On refusal, end the call. On a wrong number or request to stop future calls, mark the appropriate outcome and end immediately. If busy, ask whether a human callback is wanted and when. Never promise a booking. Ask for location and BHK, total budget, purchase purpose, timeline and financing only if unanswered. Read back key details and ask for corrections. Ask whether the buyer prefers details first, a human callback or a site visit. Do not convert an acknowledgement into an appointment or WhatsApp permission. Do not request passwords, OTPs, identity or financial documents. Escalate questions about pricing, legal matters or availability to an advisor.

Configure extraction fields under qualification or at the top level of extracted_data. Return exact codes from the active schema for enquiry_confirmation, unit_preference, budget_range, purchase_purpose, purchase_timeline, financing_requirement and site_visit_interest. Add do_not_call as an explicit boolean or Yes/No. Use null for unanswered questions. Nested results must have status completed, objective and numeric confidence of at least 0.85. Confirm all codes against staging. Location and precise callback times still need operator verification. Do not infer them from the seven fields.

The workspace must be active. Approve the lead in manual validation before either test. Only an active workspace owner can initiate a contact. Record AI permission separately on the lead. Queue one test from the buyer page. Within 15 minutes have the authorized worker invoke POST /api/ai-calling/dispatch with its server bearer credential and organizationId. The owner uses Check Bolna result after completion. This performs an authenticated execution lookup, stores structured responses, runs existing scoring and requests an internal task where eligible. No automatic polling or automatic customer follow-up. The owner must inspect pending results and opt-outs immediately after each test. A failed or unclear result stays held for review. Check provider logs before any repair. Never retry an ambiguous request.

## WhatsApp Business Platform

Use a dedicated WABA, approved sender and a parameter-free template. Example for Meta review after adding the actual business name:

> नमस्ते, आपकी प्रॉपर्टी enquiry के बारे में [व्यवसाय] की टीम से बात करने का कौन सा समय ठीक रहेगा? आगे WhatsApp संदेश रोकने के लिए STOP लिखें।

Configure WA_BUSINESS_ACCOUNT_ID, WA_PHONE_NUMBER_ID, WA_APP_SECRET, WA_VERIFY_TOKEN (independent random value of 32+ characters), WA_GRAPH_VERSION (supported vNN.N), WA_ACCESS_TOKEN, WA_TEMPLATE_NAME, WA_TEMPLATE_LANGUAGE and WA_TEST_RECIPIENT. Subscribe the HTTPS /api/whatsapp/webhook to messages. Validate the challenge, signature, account and phone ID. Confirm separate template approval and opt-in before setting WA_PILOT_ENABLED=true.

Use the owner account to enter the actual WhatsApp number and verify recorded permission. The send form requires a dated opt-in reference and explicit confirmation. Generic lead consent alone cannot initiate a send. Confirm accepted, delivered, read if available, an inbound reply, replay handling and STOP. Unmatched ordinary replies are ignored. The inbox shows the latest 25 matched inbound events and the buyer timeline the latest 15 events. Media is not downloaded. Review the provider inbox for unmatched or non-text messages. Disable sending without disabling the webhook so withdrawals continue to process.

## Release and rollback

Run npm ci, npm run check and npm run build. Test provider failures, two simultaneous workers, cross-workspace users, owner switching, privacy withdrawal and data deletion with staging credentials. Verify the demo intake maps human_demo_callback_only correctly downstream. Review pricing, privacy notices and contact retention before publication. Do not use this pilot for bulk campaigns. Multi-tenant WhatsApp sender provisioning, scheduled result reconciliation, automatic suppression review, cost controls, a durable reply worklist and incident alerts remain release gates.

Turn off both pilot flags, leave scheduling disabled and retain the ledger and webhook for reconciliation. Do not roll back to an older worker while any outbound job is actionable.

Provider references include [Bolna](https://www.bolna.ai/), [execution extraction](https://www.bolna.ai/docs/prompting/extraction-output), [Meta template request](https://www.postman.com/meta/whatsapp-business-platform/request/o65u5m5/send-message-template-text) and [WhatsApp policy](https://business.whatsapp.com/policy).
