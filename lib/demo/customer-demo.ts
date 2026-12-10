export const CUSTOMER_DEMO_ORGANIZATION_ID =
  "d410c001-0000-4000-8000-000000000001";
export const CUSTOMER_DEMO_BRANCH = "feature/customer-demo-workspace";

const BLOCKED_PROJECTS = ["haiaykipudthcbjyyjwd", "fwlbtgdtixwqyquawrdb"];

type DemoEnvironment = Record<string, string | undefined>;

export type CustomerDemoConfiguration = {
  organizationId: string;
  supabaseUrl: string;
};

/** A preview on this branch must never inherit the production database. */
export function getCustomerDemoConfiguration(
  env: DemoEnvironment = process.env,
): CustomerDemoConfiguration | null {
  const enabled = env.SALESSETU_CUSTOMER_DEMO_MODE === "1";
  if (!enabled) {
    if (env.VERCEL_GIT_COMMIT_REF === CUSTOMER_DEMO_BRANCH) {
      throw new Error("Customer demo staging configuration is pending.");
    }
    return null;
  }

  if (env.VERCEL_ENV === "production") {
    throw new Error("Customer demo mode is restricted to local or staging deployments.");
  }
  const raw = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const expected = env.SALESSETU_DEMO_EXPECTED_SUPABASE_URL ?? "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("A verified isolated staging Supabase URL is required.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username || url.password || url.search || url.hash ||
    (url.pathname !== "/" && url.pathname !== "") ||
    (!loopback && url.protocol !== "https:") ||
    (loopback && !["http:", "https:"].includes(url.protocol)) ||
    BLOCKED_PROJECTS.some((ref) => url.hostname.toLowerCase().includes(ref)) ||
    raw.replace(/\/$/, "") !== expected.replace(/\/$/, "")
  ) {
    throw new Error("Customer demo target failed the isolated staging boundary check.");
  }
  return { organizationId: CUSTOMER_DEMO_ORGANIZATION_ID, supabaseUrl: url.origin };
}

/** Authorization uses trusted Auth app_metadata, never editable user_metadata. */
export function customerDemoUserAllowed(
  configuration: CustomerDemoConfiguration | null,
  appMetadata: Record<string, unknown>,
): boolean {
  if (!configuration) return true;
  return (
    appMetadata.customer_demo === true &&
    appMetadata.customer_demo_workspace_id === configuration.organizationId
  );
}
