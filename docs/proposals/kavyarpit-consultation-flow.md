# Kavyarpit consultation — proposed isolated integration

Status: design draft, not an active workflow. No production endpoint, credentials, or real customer data.

1. Website server validates consultation data and consent, generates one stable request ID per submission, and fixes the capture route to kavyarpit-web server-side. Never accept organization or route identity from a browser.
2. Website server authenticates to a dedicated Kavyarpit-only workflow endpoint. Credentials are held only in server-side secret stores. Do not expose privileged Supabase credentials to visitors or use the existing shared attribution webhook as a trusted receipt.
3. The dedicated workflow validates authentication, payload and size, then invokes the reviewed privileged intake path. Rate limiting, replay controls, attribution sanitization and timeouts need explicit implementation.
4. Return a success receipt only after durable processing: processed status, non-nil UUID intake_id and lead_id, correct route and boolean duplicate. Pending, malformed, failed and timeout results must not be reported as confirmed success. Reuse the same idempotency key for retries.
5. Verify error and ambiguous-timeout handling, privacy-preserving logs, alarms, separate synthetic tenant routing, duplicate/retry behavior and cleanup in disposable infrastructure before any live change.
6. Identify and preserve all existing consumers of the published sales-lead-attribution webhook. Do not republish or disable it as part of this design.

The laptop local fixture is not the operational SalesSetu schema and uses a fixed synthetic body; a passing test there does not establish real end-to-end behavior. PR #129 tests a disposable schema with a test transport, not n8n production. Database privilege and guard changes remain blocked on trigger, scheduler and live migration-history reconciliation in the companion review proposal.
