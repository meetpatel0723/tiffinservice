import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";

export const instant = false;

export default async function ProviderVerificationLayout({ children }: { children: ReactNode }) {
  try {
    await requireRole(UserRoleType.PROVIDER);
  } catch {
    redirect("/provider/login");
  }
  return <>{children}</>;
}
