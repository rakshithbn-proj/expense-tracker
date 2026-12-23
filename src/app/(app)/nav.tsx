"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icon";

const items = [
  { href: "/", label: "Overview", icon: "overview" },
  { href: "/transactions", label: "Transactions", icon: "transactions" },
  { href: "/reports", label: "Reports", icon: "reports" },
  { href: "/automation", label: "Automation", icon: "automation" },
  { href: "/notifications", label: "Alerts", icon: "alerts" },
] as const;

// Desktop sidebar only; on phones these are reached from the header and the Overview.
const secondary = [
  { href: "/budgets", label: "Budgets", icon: "budgets" },
  { href: "/settings", label: "Settings", icon: "settings" },
] as const;

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

// Unread alert count on the Alerts item. The number is in the accessible name too.
function UnreadBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="ml-auto text-xs font-medium text-brand tabular-nums" data-testid="unread-alerts">
      {count > 99 ? "99+" : count}
    </span>
  );
}

const unreadLabel = (href: string, count: number) => (href === "/notifications" && count > 0 ? `, ${count} unread` : "");

export function SideNav({ unreadAlerts = 0 }: { unreadAlerts?: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {[...items, ...secondary].map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isActive(pathname, item.href) ? "page" : undefined}
          className="flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm text-muted transition-colors hover:text-foreground aria-[current=page]:bg-raised aria-[current=page]:text-foreground"
        >
          <Icon name={item.icon} />
          {item.label}
          <span className="sr-only">{unreadLabel(item.href, unreadAlerts)}</span>
          {item.href === "/notifications" && <UnreadBadge count={unreadAlerts} />}
        </Link>
      ))}
    </nav>
  );
}

export function TabBar({ unreadAlerts = 0 }: { unreadAlerts?: number }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isActive(pathname, item.href) ? "page" : undefined}
          className="relative flex flex-col items-center gap-1 py-2.5 text-[11px] text-muted aria-[current=page]:text-brand"
        >
          <Icon name={item.icon} />
          {item.label}
          <span className="sr-only">{unreadLabel(item.href, unreadAlerts)}</span>
          {item.href === "/notifications" && unreadAlerts > 0 && (
            <span aria-hidden className="absolute top-1 left-1/2 ml-2 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-medium leading-4 text-background">
              {unreadAlerts > 99 ? "99+" : unreadAlerts}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
