import Link from "next/link";
import { requireUser } from "@/server/auth/dal";
import { db } from "@/server/db/client";
import { unreadCount } from "@/server/notifications/service";
import { logout } from "./actions";
import { SideNav, TabBar } from "./nav";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const unreadAlerts = await unreadCount(db(), user.id);

  return (
    <div className="min-h-dvh md:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 overflow-y-auto border-r border-border p-4 md:flex">
        <div className="px-3 pt-3 text-lg font-medium">Expenses</div>
        <SideNav unreadAlerts={unreadAlerts} />
        <div className="mt-auto flex flex-col gap-1 px-3 pb-2 text-sm text-muted">
          <span className="truncate" title={user.email} data-testid="signed-in-as">
            {user.email}
          </span>
          <form action={logout}>
            <button type="submit" className="py-1 transition-colors hover:text-foreground">
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))] md:hidden">
          <span className="text-lg font-medium">Expenses</span>
          <div className="ml-auto flex items-center gap-5 text-sm text-muted">
            <Link href="/settings" className="py-2">
              Settings
            </Link>
            <form action={logout}>
              <button type="submit" className="py-2">
                Sign out
              </button>
            </form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 pb-28 pt-4 md:px-10 md:pb-16 md:pt-7">{children}</main>
      </div>

      <TabBar unreadAlerts={unreadAlerts} />
    </div>
  );
}
