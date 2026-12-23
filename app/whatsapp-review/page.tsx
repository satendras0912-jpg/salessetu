import { notFound } from "next/navigation";
import Studio from "./Studio";
import { reviewAccess } from "@/lib/engagement/review";
import ReviewConsole from "./ReviewConsole";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "WhatsApp sandbox | SalesSetu",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const room = await reviewAccess("recording");
  if (room)
    return (
      <Studio
        app={room.cfg.app}
        config={room.data.login_config}
        test={room.data.id}
        sender={room.route.number}
        initial={room.data.state}
        time={Date.parse(room.data.updated_at)}
      />
    );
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
