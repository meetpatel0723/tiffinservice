import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, forbidden, notFound } from "@/lib/auth/errors";
import { hashPassword } from "@/lib/auth/password";
import { isValidEmail, isValidPassword, normalizeEmail, normalizePhone, str } from "@/lib/auth/validation";
import { AccountStatus, UserRoleType } from "@/generated/prisma/client";
import { parsePageParams, paginated, requireBody, searchString } from "@/lib/admin/shared";
import { optionalStringField } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

const SUPER_ADMIN_ROLE = "SUPER_ADMIN";

const adminListSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarUrl: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  roles: { where: { role: UserRoleType.ADMIN }, select: { role: true } },
  adminProfile: {
    select: {
      id: true,
      status: true,
      createdAt: true,
      role: { select: { id: true, name: true, description: true, isSystem: true } },
    },
  },
} as const;

export async function listAdmins(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const roleId = searchParams.get("roleId");
  const status = searchParams.get("status")?.toUpperCase();

  const where: Record<string, unknown> = {
    roles: { some: { role: UserRoleType.ADMIN } },
    adminProfile: { isNot: null },
  };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q } },
    ];
  }
  if (roleId) where.adminProfile = { adminRoleId: roleId };
  if (status === "ACTIVE" || status === "SUSPENDED" || status === "DEACTIVATED") {
    where.adminProfile = { ...(where.adminProfile as object), status: status as AccountStatus };
  }

  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.take,
      select: adminListSelect,
    }),
  ]);
  return paginated(items, total, params);
}

export async function listAdminRoles() {
  const roles = await prisma.adminRole.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      description: true,
      isSystem: true,
      createdAt: true,
      _count: { select: { profiles: true, rolePermissions: true } },
      rolePermissions: {
        select: { permission: { select: { id: true, key: true, description: true } } },
      },
    },
  });
  return roles;
}

export async function listAdminPermissions() {
  return prisma.adminPermission.findMany({
    orderBy: { key: "asc" },
    select: { id: true, key: true, description: true, _count: { select: { rolePermissions: true } } },
  });
}

type AdminActor = { userId: string; isSuperAdmin: boolean; permissions: string[] };

async function getRoleOrThrow(roleId: string) {
  const role = await prisma.adminRole.findUnique({
    where: { id: roleId },
    select: {
      id: true,
      name: true,
      isSystem: true,
      rolePermissions: { select: { permission: { select: { key: true } } } },
    },
  });
  if (!role) throw notFound("Admin role not found");
  return role;
}

function rolePermissionKeys(role: { rolePermissions: { permission: { key: string } }[] }) {
  return role.rolePermissions.map((item) => item.permission.key);
}

// Non-super-admins may only grant roles/permissions that are a subset of their own.
function assertNoPrivilegeEscalation(actor: AdminActor, grantedKeys: string[]) {
  if (actor.isSuperAdmin) return;
  const own = new Set(actor.permissions);
  const excess = grantedKeys.filter((key) => !own.has(key));
  if (excess.length > 0) {
    throw forbidden("Cannot grant permissions you do not hold");
  }
}

async function countActiveSuperAdmins(excludeUserId?: string) {
  return prisma.adminProfile.count({
    where: {
      status: AccountStatus.ACTIVE,
      role: { name: SUPER_ADMIN_ROLE },
      ...(excludeUserId ? { userId: { not: excludeUserId } } : {}),
    },
  });
}

export async function createAdmin(body: unknown, actor: AdminActor) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const name = optionalStringField(body, "name", 120);
  if (!name) throw badRequest("name is required");
  const email = normalizeEmail(str(body.email));
  if (!isValidEmail(email)) throw badRequest("Enter a valid email");
  const phone = str(body.phone) ? normalizePhone(str(body.phone)) : null;
  const roleId = str(body.roleId ?? body.adminRoleId);
  if (!roleId) throw badRequest("roleId is required");
  const role = await getRoleOrThrow(roleId);

  // Only a SUPER_ADMIN may provision another SUPER_ADMIN.
  if (role.name === SUPER_ADMIN_ROLE && !actor.isSuperAdmin) {
    throw forbidden("Only a super admin can assign the SUPER_ADMIN role");
  }
  assertNoPrivilegeEscalation(actor, rolePermissionKeys(role));

  const password = str(body.password);
  let passwordHash: string;
  let generatedPassword: string | null = null;
  if (password) {
    if (!isValidPassword(password)) throw badRequest("Password must be 8-128 characters");
    passwordHash = await hashPassword(password);
  } else {
    generatedPassword = randomBytes(9).toString("base64url");
    passwordHash = await hashPassword(generatedPassword);
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, ...(phone ? [{ phone: `+91${phone}` }, { phone }] : [])] },
    select: { id: true },
  });
  if (existing) throw conflict("A user with this email or phone already exists");

  const user = await prisma.user.create({
    data: {
      name,
      email,
      phone: phone ? `+91${phone}` : null,
      passwordHash,
      roles: { create: { role: UserRoleType.ADMIN } },
      adminProfile: { create: { adminRoleId: role.id } },
    },
    select: adminListSelect,
  });

  // Return the generated password exactly once so the admin can share it securely.
  return { ...user, temporaryPassword: generatedPassword };
}

export async function updateAdmin(id: string, body: unknown, actor: AdminActor) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const target = await prisma.user.findFirst({
    where: { id, roles: { some: { role: UserRoleType.ADMIN } }, adminProfile: { isNot: null } },
    select: {
      id: true,
      adminProfile: { select: { id: true, adminRoleId: true, status: true, role: { select: { id: true, name: true } } } },
    },
  });
  if (!target?.adminProfile) throw notFound("Admin user not found");
  const profile = target.adminProfile;
  const targetIsSuperAdmin = profile.role.name === SUPER_ADMIN_ROLE;
  const isSelf = target.id === actor.userId;

  const data: Record<string, unknown> = {};
  const profileData: Record<string, unknown> = {};

  if (body.roleId !== undefined || body.adminRoleId !== undefined) {
    const roleId = str(body.roleId ?? body.adminRoleId);
    if (!roleId) throw badRequest("roleId is required");
    const role = await getRoleOrThrow(roleId);
    if (role.id === profile.adminRoleId) throw badRequest("Admin already has this role");

    // Privilege-escalation guards.
    if (role.name === SUPER_ADMIN_ROLE && !actor.isSuperAdmin) {
      throw forbidden("Only a super admin can assign the SUPER_ADMIN role");
    }
    if (targetIsSuperAdmin && !actor.isSuperAdmin) {
      throw forbidden("Only a super admin can change a SUPER_ADMIN's role");
    }
    if (isSelf && role.name !== SUPER_ADMIN_ROLE && targetIsSuperAdmin) {
      throw forbidden("You cannot remove your own SUPER_ADMIN role");
    }
    // Prevent removing the last active SUPER_ADMIN via a role change.
    if (targetIsSuperAdmin && profile.status === AccountStatus.ACTIVE && role.name !== SUPER_ADMIN_ROLE) {
      const remaining = await countActiveSuperAdmins(target.id);
      if (remaining === 0) throw conflict("Cannot remove the last active SUPER_ADMIN");
    }
    assertNoPrivilegeEscalation(actor, rolePermissionKeys(role));
    profileData.adminRoleId = role.id;
  }

  if (body.status !== undefined) {
    const status = String(body.status).toUpperCase();
    if (!["ACTIVE", "SUSPENDED", "DEACTIVATED"].includes(status)) {
      throw badRequest("status must be ACTIVE, SUSPENDED or DEACTIVATED");
    }
    const newStatus = status as AccountStatus;

    // Prevent removing the last active SUPER_ADMIN.
    if (targetIsSuperAdmin && profile.status === AccountStatus.ACTIVE && newStatus !== AccountStatus.ACTIVE) {
      const remaining = await countActiveSuperAdmins(target.id);
      if (remaining === 0) throw conflict("Cannot deactivate the last active SUPER_ADMIN");
    }
    if (isSelf && newStatus !== AccountStatus.ACTIVE) {
      throw forbidden("You cannot deactivate your own admin account");
    }
    profileData.status = newStatus;
    data.status = newStatus;
  }

  const name = optionalStringField(body, "name", 120);
  if (name !== undefined) {
    if (!name) throw badRequest("name cannot be empty");
    data.name = name;
  }

  if (Object.keys(profileData).length === 0 && Object.keys(data).length === 0) {
    throw badRequest("No updatable fields provided");
  }

  return prisma.$transaction(async (tx) => {
    if (Object.keys(profileData).length) {
      await tx.adminProfile.update({ where: { id: profile.id }, data: profileData });
      // Keep the backing user's status in sync with the admin profile.
      if (profileData.status) {
        await tx.user.update({ where: { id: target.id }, data: { status: profileData.status as AccountStatus } });
      }
    }
    if (Object.keys(data).length) {
      await tx.user.update({ where: { id: target.id }, data });
    }
    return tx.user.findUnique({ where: { id: target.id }, select: adminListSelect });
  });
}

export async function updateRolePermissions(roleId: string, body: unknown, actor: AdminActor) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const role = await getRoleOrThrow(roleId);

  // System roles that define the SUPER_ADMIN privilege set cannot be weakened.
  if (role.name === SUPER_ADMIN_ROLE) {
    throw forbidden("SUPER_ADMIN role permissions cannot be modified");
  }
  if (role.isSystem && !actor.isSuperAdmin) {
    throw forbidden("Only a super admin can modify system role permissions");
  }

  const permissionIds = body.permissionIds;
  if (!Array.isArray(permissionIds) || permissionIds.length > 200) {
    throw badRequest("permissionIds must be an array of permission ids");
  }
  const ids = [...new Set(permissionIds.map((item) => str(item)).filter(Boolean))];

  const valid = await prisma.adminPermission.findMany({
    where: { id: { in: ids } },
    select: { id: true, key: true },
  });
  if (valid.length !== ids.length) throw badRequest("One or more permission ids are invalid");
  assertNoPrivilegeEscalation(actor, valid.map((item) => item.key));

  await prisma.$transaction([
    prisma.adminRolePermission.deleteMany({ where: { adminRoleId: role.id } }),
    prisma.adminRolePermission.createMany({
      data: ids.map((permissionId) => ({ adminRoleId: role.id, adminPermissionId: permissionId })),
    }),
  ]);

  return prisma.adminRole.findUnique({
    where: { id: role.id },
    select: {
      id: true,
      name: true,
      isSystem: true,
      rolePermissions: { select: { permission: { select: { id: true, key: true } } } },
    },
  });
}
