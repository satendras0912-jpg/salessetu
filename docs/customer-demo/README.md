# Dedicated customer demo workspace

This change provisions a restricted customer-demo tenant in an **isolated staging copy of the existing SalesSetu app**. It does not turn the earlier Sites prototype into a production CRM and does not connect that prototype to customer records.

## Private activation and browser verification

The demo entry now defaults to an interactive visual command centre. A buyer funnel drills into the matching leads; location filters update the source donut, distinct-buyer milestones, deal lanes, weighted quoted pipeline, task buckets and visit desk. Deal and buyer cards open the existing operational screens. The original guided steps remain under `Guided walkthrough`. `Refresh data` reloads the saved sample records through the signed-in user's RLS and existing view permissions; no admin key or new API endpoint is used. Counts describe current records rather than invented trends or AI activity. Read errors and the 500-record limit fail visibly instead of showing incomplete zero charts.

On 11 December 2026 the isolated VPS runtime successfully replayed all 108 migrations, verified normal Auth login, the exact 31 permissions and tenant isolation, built the app and started it on server loopback. Eleven authenticated HTTP smoke checks passed, including denied owner reservation access, ignored tenant-cookie tampering and blocked live AI dispatch.

The owner established the SSH tunnel and signed in using the dedicated demo login. Browser verification then completed a fictional follow-up with an outcome, scheduled the next task for 12 December at 11:00 IST, assigned the buyer to Demo Sales Advisor, created a sample visit, recorded check-in and check-out, completed it with an outcome, and moved the lead to negotiation. Reload preserved these decisions. A sample deal next step, probability and proposed buyer offer were also saved; inventory and attribution totals rendered. These changes are sample decisions in the demo tenant and are preserved by provisioning.

Browser QA identified a deal-form timezone shift: a 16:00 wall time was interpreted in the UTC server timezone and displayed as 21:30 IST. Bare deal-form timestamps now explicitly use IST, while already zoned timestamps retain their instant; regression checks cover different server timezones, midnight and invalid dates. Demo login also opens the buyer walkthrough directly instead of the technical platform overview. Production remains unchanged until separate review and deployment.

The app systemd unit is transient and must be restarted by the operator after a VPS reboot. The URL requires the owner's tunnel and is not externally shareable. Logout/re-login QA and a separately approved private customer-access arrangement remain before external customer handoff.

## Isolation baseline

The connected hosted Supabase account exposes the existing production projects. On 11 December 2026, read-only checks on Hostinger VPS 1686739 found the KR website, KR consultation QA Postgres/PostgREST/n8n, production n8n and WAHA containers. `docker compose ls --all`, all container names/images, and a directory lookup under `/opt`, `/srv`, `/root` through depth 5 found no complete SalesSetu staging runtime. The KR consultation fixture has no Supabase Auth service and must not be treated as a working app-demo backend. No production database, production environment variable or main branch has been changed.

A PostgreSQL/PostgREST intake fixture alone is insufficient for app login. Staging must include a working isolated Supabase Auth service and Data API, the current SalesSetu schema and permission RPCs, and RLS. Public Auth registration must be disabled. Keep email, messaging, calling, n8n dispatch workers and production connector credentials out of the demo environment. Preserve the private access arrangement of the existing staging network.

## Private operator preparation on Hostinger

`scripts/customer-demo/private-stage.mjs` prepares a separate **loopback-only test runtime**, using pinned Supabase CLI 3.2.0, a separate Docker bridge with 127.0.0.1 port bindings, and a private directory at `/opt/salessetu-customer-demo`. It requires Docker 28+ and refuses routed gateways or trusted external interfaces. It never links a hosted project or starts public services. A local CLI stack is intended for operator testing, not internet deployment.

The operator must clone this feature branch into `/opt/salessetu-customer-demo/source`, with the parent directory root-owned and mode 700. With Node.js 20+ and Docker already installed, run:

```sh
npm ci
SALESSETU_PREPARE_PRIVATE_DEMO=1 node scripts/customer-demo/private-stage.mjs
```

It checks resource headroom, isolates Docker port bindings to 127.0.0.1, replays all repository migrations with the established disposable dependency manifest, disables the synthetic historical founder account and all staging cron jobs, provisions and verifies the restricted demo login, builds the app with isolated configuration, and starts a new resource-limited transient `salessetu-customer-demo` systemd unit bound to 127.0.0.1:55300. It creates no paid resources and does not modify or restart existing services. SMTP/SMS, public signup, anonymous sign-in, Realtime and dispatch workers remain disabled. The real Storage service is required to initialize `storage.buckets`/`storage.objects` for the existing document-vault migration; it is reachable only through the private gateway, the bucket remains private, and no demo upload permission/route is added. Source migration files are unchanged.

Local operator credentials, runtime identity, app environment and failure logs stay in root-only files outside git. The script prints verification summaries, never passwords or API keys. It refuses different existing runtime/configuration identities or an existing app unit instead of resetting/restarting them. Its generated historical founder fixture cannot sign in.

The historical SQL-only Auth placeholder is normalized for GoTrue: it has no usable password, a finite ban through 2100, and empty token strings in place of NULL text fields. PostgreSQL `infinity` dates and NULL confirmation tokens make Auth admin inventory fail. This normalization is restricted to the fixed passwordless staging fixture ID and refuses an unexpected credential; other users and phone values are untouched.

Full replay also exposed a historic catalogue gap: the app's dashboard and lead timeline guards reference `dashboard.view`, `lead_activities.view` and `lead_status_history.view`, but migrations never define these codes. The private operator adds only those three read-only definitions, without granting any role. The restricted demo role then receives its explicit 31-code allowlist. Source migrations and application guards remain unchanged. The fixture test now loads permission inserts from the actual migration catalogue and asserts this gap, instead of silently creating every expected permission.

Access is only from the VPS itself or an owner-established SSH tunnel forwarding **both** 55300 and 55321 to the same loopback ports. The login URL is `http://127.0.0.1:55300/login` on the tunnel owner's computer; it is not a customer-shareable internet URL. Never share root SSH access with a customer. Full browser workflow QA and a separate approved private access arrangement are required before customer handoff. This command does not merge main, modify DNS/firewalls, expose a public port, or publish a website.

## What is prepared

- One dedicated organization: `SalesSetu Customer Demo`, slug `salessetu-customer-demo`.
- One synthetic Auth login: `customer-demo@demo.salessetu.invalid`. The operator supplies a unique password through stdin. The script neither emails invitations nor prints the password, key or database connection string.
- A non-owner `customer_demo` role with an explicit operational permission allowlist. It does not inherit platform/admin, team management, exports, live AI calls, money operations or owner overrides.
- Ten fictional leads, four internal follow-ups, four visits, two deals, two fictional projects and two inventory units.
- Operational follow-ups and visits reference approved sample leads and run through the existing manual-validation triggers. New enquiries remain available for triage; the demo does not grant owner overrides or bypass validation gates.
- All sample leads have no phone number, `.invalid` emails, withdrawn communication consent and all do-not-contact flags. No official Kavyarpit assets or customer data are copied.
- A private app walkthrough at `/dashboard/demo` and a visible sample-data banner.
- Runtime checks pin the demo app to the expected staging API, block the known production projects and production deployment mode, and restrict the active organization to the trusted Auth `app_metadata` workspace marker.
- The feature branch returns HTTP 503 until demo staging configuration is supplied. It cannot silently inherit a generic preview's production database settings.
- Demo API routes and the AI provider factory block outbound dispatch. Password-reset email requests from this demo app are disabled; credentials remain operator-managed.

## Provision in verified staging

1. Verify the staging Auth API and database refer to the same isolated environment. Never use a production key or database URL. The tool requires an exact expected API origin and named staging/demo database; the standard isolated local Supabase port `55322` is also supported.
2. On the staging operator machine, check out this feature branch, run `npm ci`, and ensure `psql` is available.
3. Copy `local-staging/customer-demo/input.example.json` to a private file **outside the repository**. Fill its values locally and protect the file's permissions. Do not paste keys or passwords into chat, GitHub, PRs or build logs.
4. Run the operator command with stdin:

   ```sh
   node scripts/customer-demo/provision.mjs < /private/path/customer-demo-input.json
   ```

5. The script first checks the database identity, required schema/permissions and RLS. It then creates the marked staging Auth user, seeds the dedicated tenant in one transaction, signs in using the normal Auth API and verifies visible organizations, the exact permission set, sample leads and cross-tenant lead visibility.
6. The seed is idempotent and preserves decisions made in an existing demo. It refuses identifier collisions, other tenant memberships, ownership, unexpected assigned roles and a widened demo role. It will not repurpose another account or reset an existing password. If a new Auth user was created but the seed failed, it remains unprovisioned; a retry with the same locally held password can complete setup.

The script creates no SQL migration history entry and exposes no seeding/reset HTTP endpoint. Run it only from the verified private staging operator context.

## Configure the app preview

Set these values on the customer-demo staging deployment only:

```text
SALESSETU_CUSTOMER_DEMO_MODE=1
SALESSETU_DEMO_EXPECTED_SUPABASE_URL=<verified staging API origin>
NEXT_PUBLIC_SUPABASE_URL=<same verified staging API origin>
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<staging publishable key>
NEXT_PUBLIC_APP_URL=<private staging app origin>
```

Use the real staging public key; never put an admin/service key in a `NEXT_PUBLIC_` variable. No application admin key is needed for the customer walkthrough. Clear inherited production webhook, dispatch, provider and admin credentials from this deployment; keep production/other preview settings unchanged. Use a branch-specific preview or the existing private Hostinger staging app. Do not make a public deployment or share customer credentials without the owner's approval.

The normal login is `/login`; the guided entry is `/dashboard/demo`. An account must have the trusted `customer_demo=true` and matching workspace ID in Auth `app_metadata`. Editing `user_metadata` cannot grant demo access. The DB membership is non-owner and belongs only to the demo organization; app guards supplement the existing database RLS.

## Verification before handing the demo to customers

Run `npm run check` and `npm run build` with placeholder public configuration for compilation. The isolated PGlite tests use repository table constraints and base RBAC/RLS policies to exercise seeding, idempotence, own-tenant reads, denied cross-tenant reassignment and refusals on unexpected memberships. They are not a claim that the remote staging deployment has been tested.

On the activated staging system, additionally verify login, tenant-switch tampering, follow-up completion, visit check-in/outcomes, deal review, permission refusals, demo API 403s, unconfigured target 503s, session/logout behavior and the current schema's complete RLS/RPC paths. Hosted sign-in and the full current migration stack must pass before any customer URL is described as ready.

To revoke a customer's demo access, suspend the demo membership using the staging operator account and revoke the user's Auth sessions. An existing demo password is never silently reset by the provisioner. Production promotion or public sharing is a separate owner decision.
