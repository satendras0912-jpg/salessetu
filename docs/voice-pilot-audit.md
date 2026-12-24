# SalesSetu • AI calling and KYC release review

23 December 2026 · Development only · No live traffic

## Decision

Keep all dispatch switches off. The first workspace was enrolled, had no linked carrier account or number, had no attempts or active jobs and had a draft qualification script with recording disabled. The draft contains seven scored questions. No other workspace has been used for this audit. All test identities, numbers, accounts and provider responses in the isolated replay are synthetic.

| Stage | Finding | Control in this change |
| --- | --- | --- |
| Parent account | A credential by itself did not establish commercial approval. | Require an explicit matching approved parent ID before an external setup or dial action. This is an operator check and cannot prove contract status. |
| Tenant identity | A single matching document could mask a conflicting name. Short responses can omit identifying fields. | Check parent ownership, require independent customer KYC, reconcile incomplete creates and refuse inconsistent company names, failed checks or duplicate session tokens. |
| Changes | A manual pause could only be reversed by an operator. | Separate owner preference from operator authority. Revoking platform clearance, failing KYC or changing identity disables dialing. |
| Limits | The CRM had no monthly limit across destinations. | Serialize the last reservation per workspace in Postgres. Check consent and suppressions within that transaction. Debits survive lead deletion. Count uncertain attempts once. |
| Timing | An old queued job might outlive a change of settings. | Only fresh manual jobs created since the last settings change are eligible. Pause stops new reservations. An already authorized request may still finish. |
| Results | Separate provider reads could give scoring and opt-out logic different results. | Use the same execution for analysis and suppression. Require matching routing information. A stop in either extraction level takes precedence. |
| Privacy | Operators need scores without routinely copying conversations. | Check workspace, current lead, destination, completed receipt, review permissions and separate consent for text. Retrieve text on demand only, mask common contact patterns, truncate and render as text. Treat the preview as sensitive even after masking. |
| Billing | Duration and cost were discarded. | Report provider seconds and USD separately from carrier fees. Flag missing totals. Show pending calls, scored calls and opt-outs. |

## Release sequence

1. Review the additive migration and app together. Keep the pilot flag and individual routes disabled. After release approval, apply the migration before serving the new UI. Confirm owner switches are false, caps are zero and private functions remain service-only. Revoke platform authorization and disable global dispatch before any rollback.
2. Obtain written Vobiz confirmation on account class, commercial authorization, sub-account access and compatibility. Leave VOBIZ_APPROVED_PARENT_ID unset until authorized. Only a platform operator may store it server-side with the matching parent account credentials. Keep any commercial agreement outside the application.
3. The first owner may review the legal name locally. A separate affirmative choice is required to provision an account. If a request times out or the provider response cannot be linked, reconcile the existing account before another attempt. No automated retries. Correct failed document checks only on the official hosted page. Refresh after returning. A redirect never grants clearance.
4. Obtain separate approval for a paid line. Validate the dedicated line and agent against both providers. Confirm the provider agent has the approved script, correct recording and retention settings, correct outbound caller ID, duration and STOP behavior. The language selector sends salessetu_style as hindi or hinglish. The Bolna agent must read that variable or have the matching script deployed manually. The CRM does not modify a remote agent.
5. The owner sets an attempt cap (0–1000, default 0). This is a count limit, not a monetary ceiling. The number of attempts resets at the IST month boundary. Verify the carrier bill separately. After explicit test authorization only, follow the [pilot runbook](india-engagement-pilot.md) and enable the owner control for the allowlisted internal recipient. Cap, authorization, current consent and suppression are checked again before dispatch. Never retry an ambiguous outcome.
6. Reconcile the result manually. If data is incomplete, leave the hold in place. Review any contact request before following up. The consent checkbox governs CRM review of text. It does not change the provider's own processing, and regex masking cannot remove all personal information.

## Evidence and limits

Run the focused checks with synthetic data in local PGlite and mocked HTTP responses.

```sh
node --test --test-name-pattern=Kavyarpit scripts/engagement/kavyarpit-voice.test.mjs scripts/engagement/tenant-voice.test.mjs
```

Checks cover owner and non-owner access, anonymous grants, revocation, stale or mismatched setup, cap boundaries, IST month accounting, DNC, seven weighted fields, no implied booking, mixed stop signals, matching execution IDs, text consent and rendered controls. The tests cannot establish actual Vobiz account eligibility, provider-side recording settings, actual number assignment, network delivery or live billing.

See [Vobiz sub-account KYC](https://www.vobiz.ai/docs/sub-accounts/kyc/overview), [Vobiz terms](https://www.vobiz.ai/legal/), [Bolna execution](https://www.bolna.ai/docs/api-reference/executions/get_execution).

## Recovery after sub-account creation

Apply the pending-subaccount migration before deploying the server and owner page.
Keep the approved parent unset until written eligibility is confirmed. Keep pilot
dispatch and customer messaging off. No step here orders a line or approves calling.

- The create operation needs explicit owner confirmation. It can trigger provider
  KYC reminders. Never exercise it against Vobiz during offline testing.
- The server reserves the returned sub-account ID and stores the encrypted token
  before reading the provider again. Review rows cannot grant access to KYC,
  line pairing or calling. Only the initiating owner may check a saved receipt.
- **Check existing Vobiz account** reads that exact account under the approved
  parent and checks its KYC record. No form-supplied sub-account ID is accepted.
  A successful match advances to linked with calls blocked and KYC pending.
  Refresh separately to apply document and carrier checks.
- If the initial POST times out, the receipt cannot be saved, or ownership fields
  are missing, keep the hold. An operator must reconcile the original request
  with Vobiz. Do not reset the row, create a second account or ask for tokens in chat.
  On rollback, preserve pending receipts and pause provisioning until restored.

Run the isolated recovery exercise with synthetic Kavyarpit data using
`node --test scripts/engagement/kavyarpit-subaccount.test.mjs`.
The fixture loads the voice migrations on a minimal local database and mocks all HTTP.
See [creation](https://www.vobiz.ai/docs/sub-accounts/create-subaccount) and
[customer verification](https://www.vobiz.ai/docs/sub-accounts/kyc/overview).
