import { getSessionUser, type AuthUser } from "@/lib/auth/session";
import { forbidden, unauthorized } from "@/lib/auth/errors";
import { UserRoleType } from "@/generated/prisma/client";

export async function getCurrentUser(): Promise<AuthUser | null> {
  return getSessionUser();
}

export async function requireAuth(): Promise<AuthUser> {
  const user = await getSessionUser();
  if (!user) throw unauthorized();
  return user;
}

export async function requireRole(role: UserRoleType): Promise<AuthUser> {
  const user = await requireAuth();
  if (!user.roles.some((userRole) => userRole.role === role)) throw forbidden();
  return user;
}

export async function requirePermission(permission: string): Promise<AuthUser> {
  const user = await requireRole(UserRoleType.ADMIN);
  const permissions = user.adminProfile?.role.rolePermissions.map((item) => item.permission.key) ?? [];
  if (!permissions.includes(permission)) throw forbidden();
  return user;
}

export async function requireProviderBusinessAccess(businessId: string) {
  const user = await requireRole(UserRoleType.PROVIDER);
  const business = user.providerProfile?.businesses.find((item) => item.id === businessId || item.slug === businessId);
  if (!business) throw forbidden("Provider business access denied");
  return business;
}
