import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");
// Embedded PostgreSQL only. No DSN, provider keys, remote connections or external jobs.
// Stubs model the Supabase auth claims and the catalog entries used by older migrations.
export async function replay(run) {
  const db = new PGlite({ extensions: { pgcrypto } });
  let step = "bootstrap";
  try {
    await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create role supabase_admin;
    create role authenticator;
    create schema auth;
    create schema storage;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    set search_path=public,extensions;
    create table auth.users (id uuid primary key,instance_id uuid,aud text,role text,email text,phone text,encrypted_password text,
      email_confirmed_at timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb,created_at timestamptz,updated_at timestamptz,deleted_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select current_setting('request.jwt.claim.role',true) $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key,bucket_id text,name text);
    create publication supabase_realtime;
    create schema cron;
    create table cron.job(jobname text);
    create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
    create function cron.unschedule(text) returns boolean language sql as $$select true$$;
    grant usage on schema auth,storage,extensions,public to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
  `);
    const path = "supabase/migrations/";
    const order = (s) => s.replace("20261102093000", "20261102100050");
    const files = readdirSync(path)
      .filter((x) => x.endsWith(".sql"))
      .sort((a, b) => order(a).localeCompare(order(b)));
    const seed = read("local-staging/scripts/replay-all-migrations-ci.sh")
      .split("<<'SQL'\n")[1]
      .split("\nSQL\n")[0];
    for (const file of files) {
      step = file;
      if (file.endsWith("_database_access_boundaries.sql")) {
        await db.exec(`create temp table prior_rights as
        select oid,has_function_privilege('service_role',oid,'EXECUTE') worker,
        has_function_privilege('authenticated',oid,'EXECUTE') member
        from pg_proc where pronamespace='public'::regnamespace and prosecdef`);
      }
      if (file.startsWith("037_")) {
        // Include the separately versioned production permission bootstrap and
        // the audit routines, without starting the optional audit batch.
        await db.exec(
          read(
            "supabase/patches/036_batched_fk_orphan_integrity_audit.sql",
          ).split("-- PROCESS FIRST BATCH")[0],
        );
        await db.exec(seed);
      }
      const sql = read(path + file).replace(
        /^create extension if not exists pg_(cron|net) with schema extensions;/gim,
        "",
      );
      await db.exec(sql);
      if (file.startsWith("037_"))
        await db.exec(
          read("supabase/patches/037_database_permission_service.sql"),
        );
    }
    step = "tenant assertions";
    await run(db, files.length);
  } catch (e) {
    throw new Error(step + " - " + e.message + " " + (e.where ?? ""), {
      cause: e,
    });
  } finally {
    await db.close();
  }
}
