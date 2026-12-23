"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type DashboardSidebarProps = {
  organizationName: string;
  userEmail: string;
  roleLabel: string;
  isOwner: boolean;
  permissionCodes: readonly string[];
};

type NavigationItem = {
  href: string;
  label: string;
  description: string;
  permission?: string;
  additionalPermission?: string;
  ownerOnly?: boolean;
  exact?: boolean;
};

const navigationItems: NavigationItem[] = [
  {
    href: "/dashboard",
    label: "Overview",
    description: "Workspace summary",
    permission: "dashboard.view",
    exact: true,
  },
  {
    href: "/dashboard/leads",
    label: "Lead Operations",
    description: "Validation and assignment",
    permission: "leads.view",
  },
  {
    href: "/dashboard/deals",
    label: "Deals",
    description: "Pipeline, booking and collections",
    permission: "deals.view",
  },
  {
    href: "/dashboard/lead-validation",
    label: "Lead Validation",
    description: "Manual qualification queue",
    permission: "lead_validation.review",
    exact: true,
  },
  {
    href: "/dashboard/site-visits",
    label: "Site Visits",
    description: "Property visit calendar and actions",
    permission: "site_visits.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/analytics/attribution",
    label: "Attribution",
    description: "Source, campaign and GEO outcomes",
    permission: "deals.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/channels",
    label: "Calls & WhatsApp",
    description: "Simulator and channel setup",
    ownerOnly: true,
    permission: "dashboard.view",
    additionalPermission: "leads.view",
  },
  {
    href: "/dashboard/follow-ups",
    label: "Follow-ups",
    description: "Callbacks and next steps",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/follow-ups/sla",
    label: "SLA Alerts",
    description: "At-risk and overdue tasks",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/follow-ups/insights",
    label: "Follow-up Insights",
    description: "GEO workload and priorities",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/follow-ups/coverage",
    label: "GEO Coverage",
    description: "Area queues and future routing",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/follow-ups/geo-mapping",
    label: "GEO Mapping",
    description: "Tag leads awaiting an area",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/follow-ups/readiness",
    label: "GEO Readiness",
    description: "Area backlog and mapping health",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/follow-ups/team-onboarding",
    label: "GEO Team Coverage",
    description: "Set manual area responsibility",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/follow-ups/routing-simulator",
    label: "GEO Simulator",
    description: "Read-only routing dry run",
    permission: "followups.view",
    additionalPermission: "leads.view",
    exact: true,
  },
  {
    href: "/dashboard/inventory",
    label: "Inventory",
    description: "Projects, units and availability",
    permission: "inventory.view",
    exact: true,
  },
  {
    href: "/dashboard/deals/reservations",
    label: "Reservation Alerts",
    description: "Booking holds and unit release health",
    permission: "inventory.view",
    ownerOnly: true,
    exact: true,
  },
  {
    href: "/dashboard/deals/collections",
    label: "Payment Due Alerts",
    description: "Overdue and upcoming collections",
    permission: "deals.view",
    ownerOnly: true,
    exact: true,
  },
  {
    href: "/dashboard/deals/reconciliation",
    label: "Collection Reconciliation",
    description: "Aging, ledger and collection totals",
    permission: "deals.view",
    ownerOnly: true,
    exact: true,
  },
  {
    href: "/dashboard/deals/receipt-approvals",
    label: "Receipt Approvals",
    description: "Verify submitted collection receipts",
    permission: "deals.view",
    ownerOnly: true,
    exact: true,
  },
  {
    href: "/dashboard/deals/document-reviews",
    label: "Document Reviews",
    description: "Review booking documents needing attention",
    permission: "deals.view",
    ownerOnly: true,
    exact: true,
  },
  {
    href: "/dashboard/team",
    label: "Sales Agents",
    description: "Invite and manage your team",
    permission: "organization.manage_members",
  },
  {
    href: "/dashboard/context",
    label: "Organization Context",
    description: "Membership and role details",
    permission: "dashboard.context.read",
  },
  {
    href: "/dashboard/pilot-launch",
    label: "Workspace setup",
    description: "Tenant setup checklist",
    permission: "dashboard.view",
    ownerOnly: true,
    exact: true,
  },
];

function isNavigationItemActive(
  pathname: string,
  item: NavigationItem,
): boolean {
  if (item.exact) {
    return pathname === item.href;
  }

  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavigationLink({
  item,
  pathname,
}: {
  item: NavigationItem;
  pathname: string;
}) {
  const active = isNavigationItemActive(pathname, item);

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={[
        "block rounded-2xl border px-5 py-4 transition",
        active
          ? "border-cyan-500/60 bg-cyan-500/10 text-white"
          : "border-transparent text-slate-300 hover:border-slate-700 hover:bg-slate-900 hover:text-white",
      ].join(" ")}
    >
      <span className="block font-semibold">{item.label}</span>

      <span
        className={[
          "mt-1 block text-sm",
          active ? "text-cyan-300" : "text-slate-500",
        ].join(" ")}
      >
        {item.description}
      </span>
    </Link>
  );
}

export default function DashboardSidebar({
  organizationName,
  userEmail,
  roleLabel,
  isOwner,
  permissionCodes,
}: DashboardSidebarProps) {
  const pathname = usePathname();

  const canAccess = (item: NavigationItem): boolean => {
    if (item.ownerOnly && !isOwner) {
      return false;
    }

    if (isOwner || !item.permission) {
      return true;
    }

    return (
      permissionCodes.includes(item.permission) &&
      (!item.additionalPermission ||
        permissionCodes.includes(item.additionalPermission))
    );
  };

  const visibleNavigationItems = navigationItems.filter(canAccess);

  const mainNav = [
    ["/dashboard", "Today"],
    ["/dashboard/leads", "Leads"],
    ["/dashboard/site-visits", "Visits"],
    isOwner
      ? ["/dashboard/channels/whatsapp", "Inbox"]
      : ["/dashboard/follow-ups", "Tasks"],
  ].filter(
    ([href]) =>
      visibleNavigationItems.some((item) => item.href === href) ||
      (href === "/dashboard/channels/whatsapp" && isOwner),
  );
  const other = visibleNavigationItems.filter(
    (item) => !mainNav.some(([href]) => href === item.href),
  );
  return (
    <>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col border-r border-slate-800 bg-slate-900 lg:flex">
        <div className="border-b border-slate-800 px-6 py-7">
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-cyan-400">
            SalesSetu
          </p>

          <h2 className="mt-3 text-2xl font-bold text-white">
            Enterprise Console
          </h2>
        </div>

        <div className="border-b border-slate-800 px-6 py-6">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Active workspace
          </p>

          <p className="mt-3 truncate text-lg font-semibold text-white">
            {organizationName}
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-full border border-cyan-500/50 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              {roleLabel}
            </span>

            {isOwner ? (
              <span className="rounded-full border border-amber-500/50 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
                Owner
              </span>
            ) : null}
          </div>
        </div>

        <nav
          aria-label="Dashboard navigation"
          className="flex-1 space-y-2 overflow-y-auto px-4 py-5"
        >
          {visibleNavigationItems.map((item) => (
            <NavigationLink key={item.href} item={item} pathname={pathname} />
          ))}
        </nav>

        <div className="border-t border-slate-800 px-6 py-6">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Signed in as
          </p>

          <p className="mt-2 truncate text-sm font-medium text-slate-200">
            {userEmail}
          </p>
        </div>
      </aside>

      {/* Mobile navigation */}
      <section className="border-b border-slate-800 bg-slate-900 px-4 py-4 lg:hidden">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-cyan-400">
            SalesSetu Enterprise
          </p>

          <p className="mt-1 truncate font-semibold text-white">
            {organizationName}
          </p>
        </div>

        <nav
          aria-label="Mobile dashboard navigation"
          className="mt-3 flex flex-wrap gap-1"
        >
          {mainNav.map(([href, label]) => {
            const active =
              pathname === href ||
              (href !== "/dashboard" && pathname.startsWith(href + "/"));
            return (
              <Link
                key={href}
                prefetch={false}
                href={href}
                aria-current={active ? "page" : undefined}
                className={
                  "flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-lg px-1 text-sm font-semibold " +
                  (active
                    ? "bg-cyan-300 text-slate-950"
                    : "text-slate-200 hover:bg-slate-800")
                }
              >
                {label}
              </Link>
            );
          })}
          {other.length > 0 && (
            <details
              key={pathname}
              className="group min-w-12 flex-1 open:basis-full"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-lg bg-slate-800 text-sm font-semibold text-cyan-200">
                <span className="group-open:hidden">More</span>
                <span className="hidden group-open:inline">Close menu ↑</span>
              </summary>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {other.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    aria-current={
                      isNavigationItemActive(pathname, item)
                        ? "page"
                        : undefined
                    }
                    className="flex min-h-12 items-center rounded-xl border border-slate-700 p-3 text-sm text-slate-100 aria-[current=page]:border-cyan-300"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </details>
          )}
        </nav>
      </section>
    </>
  );
}
