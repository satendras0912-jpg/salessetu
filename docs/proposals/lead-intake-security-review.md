# Draft: restrict lead intake RPCs — review proposal only

Status: NOT A MIGRATION. Do not execute or deploy this proposal.

## Evidence

Read-only metadata on 2026-11-29 found that public.ingest_lead_capture_intake(jsonb) and public.attempt_lead_capture_intake(uuid) are executable by anon and authenticated as well as service_role. Their service-role check uses a null-unsafe comparison. These observations establish a hardening gap; they do not establish an exploit or actual abuse.

## Proposed change for a separately authored forward migration

1. Revoke EXECUTE on both exact signatures from PUBLIC, anon, and authenticated; retain EXECUTE for service_role.
2. Replace each service-role guard with a null-safe comparison (auth.role() IS DISTINCT FROM 'service_role'), preserving all other function behavior.
3. Ensure trigger and retry paths continue to work with their real execution context. Inspect ownership, effective role inheritance, grants, trigger security context, service role tokens, and all internal callers before choosing the final implementation.
4. Author the actual migration using the Supabase CLI only after reconciling live migration history. Do not change historical migration files.

A prior branch, feature/harden-lead-capture-rpc-execute, has a forward migration that addresses only the ingest function's grants; it does not by itself address both functions or the null-safe guard. It has diverged from main and must not be merged as-is.

## Validation and release gates

- Compare exact live function definitions, signatures and grants with the target baseline; fail closed if unexpected schema drift is present.
- Reconcile 045 recorded migrations with repository migration history; reproduce ordering in a disposable environment. CI-only dependency reordering is not production history reconciliation.
- Verify that authorized insert triggers, retries and service-role callers remain functional; test anon, authenticated and null-role denial with synthetic records.
- Test idempotency and tenant isolation with the actual schema and a disposable database. PR #129 provides relevant test-only examples; it is not a production migration.
- Map published n8n workflows and all callers before changing grants or response behavior; the SalesSetu demo API's default webhook points to sales-lead-attribution, though environment overrides and published production versions are not yet verified.
- Require reviewed rollback and verification steps, then separate approval before production migration, production workflow changes, or live synthetic tests.

No database changes, webhook calls, customer data, live leads, deployment, or workflow modifications are part of this proposal.

## Additional caller and retry findings (read-only, 2026-11-29)

`enqueue_lead_capture_intake_processing()` and `retry_lead_capture_intakes(integer)` are SECURITY DEFINER functions owned by postgres that call `attempt_lead_capture_intake(uuid)`. The retry RPC itself is executable by anon and authenticated and has the same null-unsafe role guard. Determine whether it needs restriction and a null-safe guard as part of the reviewed fix; inspect all legitimate consumers and scheduler execution contexts first. A stricter null guard may break trigger or scheduled processing when auth.role() is NULL. Do not infer abuse solely from privilege metadata.

Published n8n version 1939a266 has a POST webhook with no n8n webhook authentication, responds immediately, and maps route_key from the incoming body. The current editor and published versions differ. Its table selector did not finish loading in the read-only history view; the target and any upstream proxy protections remain unverified. A separate authenticated flow should be tested without altering this shared published webhook.

## Candidate SQL for disposable review only

This candidate is deliberately not in the migrations directory and MUST NOT be run against production. It illustrates the privilege and null-guard change, but is not approved: trigger, scheduler and retry paths may legitimately use a null JWT role and must be redesigned or demonstrated compatible before a migration is authored. It has not been executed or tested in this PR.

```sql
begin;

do $review_only$
declare
  target regprocedure;
  original_definition text;
  proposed_definition text;
begin
  foreach target in array array[
    'public.ingest_lead_capture_intake(jsonb)'::regprocedure,
    'public.attempt_lead_capture_intake(uuid)'::regprocedure,
    'public.retry_lead_capture_intakes(integer)'::regprocedure
  ]
  loop
    original_definition := pg_get_functiondef(target);
    if (length(original_definition) - length(replace(original_definition,
         'auth.role() <> ''service_role''', '')))
         / length('auth.role() <> ''service_role''') <> 1 then
      raise exception 'Unexpected guard in %', target;
    end if;
    proposed_definition := replace(original_definition,
      'auth.role() <> ''service_role''',
      'auth.role() is distinct from ''service_role''');
    execute proposed_definition;
  end loop;
end
$review_only$;

revoke execute on function public.ingest_lead_capture_intake(jsonb) from public, anon, authenticated;
revoke execute on function public.attempt_lead_capture_intake(uuid) from public, anon, authenticated;
revoke execute on function public.retry_lead_capture_intakes(integer) from public, anon, authenticated;
grant execute on function public.ingest_lead_capture_intake(jsonb) to service_role;
grant execute on function public.attempt_lead_capture_intake(uuid) to service_role;
grant execute on function public.retry_lead_capture_intakes(integer) to service_role;

commit;
```

In particular, this candidate deliberately fails closed on null role; whether this breaks existing database-origin trigger or retry calls is unresolved. A production-ready fix may need a different privileged internal-function design rather than this replacement. No credential, webhook, or row-level data is included.
