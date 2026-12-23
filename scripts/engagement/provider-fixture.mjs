import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

import crypto from "node:crypto";

export const target = "+919000000000";
export const env = {
  ENGAGEMENT_ORG_ID: "org",
  WA_PHONE_NUMBER_ID: "123",
  WA_BUSINESS_ACCOUNT_ID: "456",
  WA_APP_SECRET: "x".repeat(32),
  WA_VERIFY_TOKEN: "y".repeat(32),
  WA_GRAPH_VERSION: "v23.0",
  WA_TEMPLATE_NAME: "buyer_update",
  WA_TEMPLATE_LANGUAGE: "hi",
  WA_ACCESS_TOKEN: "test",
  WA_TEST_RECIPIENT: target,
  WA_PILOT_ENABLED: "true",
  BOLNA_AGENT_ID: "agent-001",
  BOLNA_CONNECTION_ID: "connection",
  BOLNA_API_KEY: "test",
  BOLNA_TEST_RECIPIENT: target,
  BOLNA_FROM_NUMBER: "+911100000000",
  BOLNA_PILOT_ENABLED: "true",
};
export function harness(overrides = {}, reply = {}) {
  const calls = [];
  const cfg = { ...env, ...overrides };
  cfg.BOLNA_TENANTS_JSON =
    overrides.BOLNA_TENANTS_JSON ??
    JSON.stringify({
      [cfg.ENGAGEMENT_ORG_ID]: {
        agent: cfg.BOLNA_AGENT_ID,
        connection: cfg.BOLNA_CONNECTION_ID,
        sub: "SA_Fixture",
        token: cfg.BOLNA_API_KEY,
        target: cfg.BOLNA_TEST_RECIPIENT,
        from: cfg.BOLNA_FROM_NUMBER,
        enabled: true,
      },
    });
  function load(path) {
    const exports = {};
    vm.runInNewContext(
      ts.transpileModule(
        readFileSync(
          new URL("../../lib/" + path + ".ts", import.meta.url),
          "utf8",
        ),
        {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
          },
        },
      ).outputText,
      {
        exports,
        Buffer,
        AbortSignal,
        URL,
        URLSearchParams,
        process: { env: cfg },
        require(name) {
          if (name.endsWith("/voice/tenant"))
            return {
              assertDispatchReady: async () => {
                if (overrides.blocked) throw Error("Blocked");
                return "hindi";
              },
            };
          if (name === "node:crypto") return crypto;
          if (name.endsWith("phone")) return load("engagement/phone");
          if (name !== "server-only") throw Error(name);
        },
        async fetch(url, opts) {
          calls.push({ url, opts });
          return {
            ok: true,
            json: async () =>
              typeof reply === "function" ? reply(url, opts) : reply,
          };
        },
      },
    );
    return exports;
  }
  const wa = load("engagement/whatsapp"),
    voice = load("ai-calling/providers/bolna");
  return {
    wa,
    voice,
    calls,
    adapter: () =>
      new voice.BolnaAdapter(
        overrides.ENGAGEMENT_ORG_ID ?? "org",
        overrides.BOLNA_CONNECTION_ID ?? "connection",
      ),
  };
}
