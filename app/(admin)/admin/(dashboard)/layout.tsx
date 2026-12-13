import type { ReactNode } from "react";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { AdminStoreProvider } from "@/lib/admin/store";
import { AdminDashboardShell } from "@/components/admin/layout/topbar";

export const instant = false;

export default async function AdminDashboardLayout({ children }: { children: ReactNode }) {
  try {
    await requireRole(UserRoleType.ADMIN);
  } catch {
    redirect("/admin/login");
  }

  return (
    <AdminStoreProvider>
      <Suspense fallback={<div className="min-h-screen bg-muted/40" />}>
        <AdminDashboardShell>
          <Suspense fallback={<div className="min-h-[60vh]" />}>
            {children}
          </Suspense>
        </AdminDashboardShell>
      </Suspense>
    </AdminStoreProvider>
  );
}
