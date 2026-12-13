import type { ReactNode } from "react";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { ProviderStoreProvider } from "@/lib/provider/store";
import { ProviderDashboardShell } from "@/components/provider/layout/dashboard-shell";

export const instant = false;

export default async function ProviderDashboardLayout({ children }: { children: ReactNode }) {
  try {
    await requireRole(UserRoleType.PROVIDER);
  } catch {
    redirect("/provider/login");
  }

  return (
    <ProviderStoreProvider>
      <Suspense fallback={<div className="min-h-screen bg-muted" />}>
        <ProviderDashboardShell>
          <Suspense fallback={<div className="min-h-[60vh]" />}>
            {children}
          </Suspense>
        </ProviderDashboardShell>
      </Suspense>
    </ProviderStoreProvider>
  );
}
