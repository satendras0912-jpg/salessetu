"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { owner, waPage, uuid } from "@/lib/engagement/workspace";
import { advance, connect, rollout } from "@/lib/engagement/embedded";
import { type Assets } from "@/lib/engagement/embedded-events";
export async function openSignup(expected: string) {
  const { org, actor } = await owner();
  if (expected !== org) return null;
  const cfg = rollout(org);
  if (!cfg) return null;
  const ticket = randomUUID();
  if (!(await advance({ org, actor, app: cfg.app, ticket }, "begin")))
    return null;
  return {
    ticket,
    app: cfg.app,
    config: cfg.config,
    number: cfg.number,
    version: cfg.version,
  };
}
export async function finishSignup(
  expected: string,
  ticket: string,
  number: string,
  assets: Assets,
  code: string,
  pin: string,
) {
  const { org, actor } = await owner();
  const cfg = rollout(org);
  if (
    org !== expected ||
    !cfg ||
    cfg.number !== number ||
    typeof ticket !== "string" ||
    !uuid.test(ticket)
  )
    return "invalid";
  const result = await connect(
    { org, actor, app: cfg.app, ticket },
    assets,
    code,
    pin,
  );
  revalidatePath(waPage);
  return result;
}
