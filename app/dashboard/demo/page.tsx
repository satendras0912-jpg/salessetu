import { notFound } from "next/navigation";
import { requirePermissionAccess } from "@/lib/auth/access-control";
import { getCustomerDemoConfiguration } from "@/lib/demo/customer-demo";
import { getDemoVisualDashboard } from "@/lib/demo/visual-dashboard-service";
import VisualDemoDashboard from "@/components/demo/VisualDemoDashboard";

export const metadata = { title: "Customer Demo | SalesSetu", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function CustomerDemoPage() {
  const demo = getCustomerDemoConfiguration();
  if (!demo) notFound();
  const { context } = await requirePermissionAccess({ allOf: ["dashboard.view"] });
  if (context.organization?.id !== demo.organizationId) notFound();
  const data = await getDemoVisualDashboard();
  return <VisualDemoDashboard data={data} />;
}
