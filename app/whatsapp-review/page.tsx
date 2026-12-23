import { notFound } from "next/navigation";
import { reviewAccess } from "@/lib/engagement/review";
import ReviewConsole from "./ReviewConsole";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "WhatsApp sandbox | SalesSetu",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const ctx = await reviewAccess();
  if (!ctx) notFound();
  return (
    <ReviewConsole
      test={ctx.data.id}
      sender={ctx.route.number}
      initial={ctx.data.state}
      time={ctx.data.updated_at}
    />
  );
}
