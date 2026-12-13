import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { requireBody, searchString } from "@/lib/admin/shared";
import { optionalStringField } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

export async function listSettings(searchParams: URLSearchParams) {
  const group = searchParams.get("group");
  const q = searchString(searchParams);
  const where: Record<string, unknown> = {};
  if (group) where.group = group;
  if (q) {
    where.OR = [
      { key: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }
  const items = await prisma.platformSetting.findMany({
    where,
    orderBy: [{ group: "asc" }, { key: "asc" }],
    select: {
      key: true,
      value: true,
      group: true,
      description: true,
      updatedAt: true,
      updatedBy: { select: { id: true, name: true, email: true } },
    },
  });
  return { data: items };
}

export async function upsertSetting(key: string, body: unknown, adminUserId: string) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  if (!/^[a-zA-Z0-9_.:-]{1,120}$/.test(key)) {
    throw badRequest("Invalid setting key");
  }
  if (!("value" in body)) throw badRequest("value is required");

  const value = body.value;
  // Settings must be JSON-serializable primitives/objects; reject functions/symbols implicitly.
  if (value === undefined) throw badRequest("value is required");
  try {
    JSON.stringify(value);
  } catch {
    throw badRequest("value must be JSON-serializable");
  }

  const group = optionalStringField(body, "group", 120);
  const description = optionalStringField(body, "description", 500);

  return prisma.platformSetting.upsert({
    where: { key },
    create: {
      key,
      value: value as never,
      group: group ?? null,
      description: description ?? null,
      updatedById: adminUserId,
    },
    update: {
      value: value as never,
      ...(group !== undefined ? { group } : {}),
      ...(description !== undefined ? { description } : {}),
      updatedById: adminUserId,
    },
    select: { key: true, value: true, group: true, description: true, updatedAt: true },
  });
}

export async function deleteSetting(key: string) {
  const existing = await prisma.platformSetting.findUnique({ where: { key }, select: { key: true } });
  if (!existing) throw notFound("Setting not found");
  await prisma.platformSetting.delete({ where: { key } });
  return { ok: true };
}
