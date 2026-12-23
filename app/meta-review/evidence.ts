"use server";
import { createHash } from "node:crypto";
import { platform } from "@/lib/engagement/embedded";
import { createAdminClient } from "@/lib/supabase/admin";

// A reviewer key is never a CRM identity or a Supabase session.
export async function evidence(key: string) {
  if (typeof key !== "string" || !/^ssr_[a-zA-Z0-9_-]{43}$/.test(key))
    return null;
  const cfg = platform();
  if (!cfg) return null;
  try {
    const proof = createHash("sha256").update(key).digest("hex");
    const { data: r, error } = await createAdminClient()
      .rpc("read_wa_evidence", { proof, app: cfg.app })
      .maybeSingle<{
        total: number;
        receipt: string;
        valid_until: string;
        synced: string;
        changed: string;
      }>();
    if (
      error ||
      !r ||
      !(Date.parse(r.valid_until) > Date.now()) ||
      !Number.isInteger(r.total) ||
      !["accepted", "sent", "delivered", "read"].includes(r.receipt)
    )
      return null;
    return {
      count: r.total,
      state: r.receipt,
      valid: Date.parse(r.valid_until),
      synced: Date.parse(r.synced),
      updated: Date.parse(r.changed),
    };
  } catch {
    return null;
  }
}
