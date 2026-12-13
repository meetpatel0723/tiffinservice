import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";

export const instant = false;

export default async function CustomerAccountLayout({ children }: { children: ReactNode }) {
  try {
    await requireRole(UserRoleType.CUSTOMER);
  } catch {
    redirect("/login");
  }
  return <>{children}</>;
}
