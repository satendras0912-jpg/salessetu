# Workspace access checks

Run `npm ci` and `npm run check`. For the focused test use `node --test scripts/security/tenant.test.mjs`. This starts embedded PostgreSQL and loads the repository migration sequence, including the staging dependency order and two historical patches. Auth claims, Storage and scheduling are simulated. No customer records or provider credentials are needed.

The test uses two synthetic workspaces. It covers scoped lead capture, duplicate submissions, manual review, site visits, follow-up creation, membership removal, account suspension and service access. Run hosted sign-in, reporting and external integrations separately with test accounts before enabling new contact channels.

## Change control

- Compare effective EXECUTE permissions by full function signature for anon, authenticated and service_role before and after each change. Retain the prior ACLs, policy definitions and affected helper definitions privately for recovery.
- The migration limits existing public-schema definer functions and restricts selected CRM tables to active members of active organizations. It preserves existing role-specific filters. It leaves global default privileges unchanged.
- Set explicit permissions when adding functions. Review each public contract and ensure that background workers use server-side credentials. The test checks the exact public signatures.
- Check the hosted migration ledger before deployment. Skip versions already applied. Verify that intake, worklists, scheduling and aggregate reporting have their expected permissions afterward.
- If a workflow loses access, pause that workflow and verify its intended role. Prefer a scoped correction. For a full rollback use the captured definitions and grants in one transaction, remove only policies introduced by this version, reload the API schema and compare against the pre-change snapshot.
