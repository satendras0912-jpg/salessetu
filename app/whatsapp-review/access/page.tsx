import { notFound } from "next/navigation";
import { reviewAccess } from "@/lib/engagement/review";
import Access from "./Access";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Reviewer access | SalesSetu",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const ctx = await reviewAccess("manage");
  if (!ctx) notFound();
  const t = ctx.data;
  return (
    <Access
      id={t.id}
      end={ctx.until}
      ready={
        !!t.synced_at &&
        ["accepted", "sent", "delivered", "read"].includes(t.state)
      }
      recording={ctx.open && t.state === "ready"}
    />
  );
}
