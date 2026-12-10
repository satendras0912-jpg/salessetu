import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recoveryLandingDestination } from "@/lib/auth/recovery-routing";

import { updateSession } from "@/lib/supabase/proxy";
import { getCustomerDemoConfiguration } from "@/lib/demo/customer-demo";

export async function proxy(request: NextRequest) {
  let demo;
  try {
    demo = getCustomerDemoConfiguration();
  } catch {
    return new NextResponse("SalesSetu customer demo staging setup is pending.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  if (demo && request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "External API workflows are disabled in the customer demo." }, {
      status: 403,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  if (request.nextUrl.pathname === "/") {
    const destination = recoveryLandingDestination(request.nextUrl.searchParams);
    if (destination) {
      const response = NextResponse.redirect(new URL(destination, request.url));
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("Referrer-Policy", "no-referrer");
      return response;
    }
  }
  const response = await updateSession(request);
  if (demo) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "no-store");
    if (request.nextUrl.pathname === "/") return NextResponse.redirect(new URL("/dashboard/demo", request.url));
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
