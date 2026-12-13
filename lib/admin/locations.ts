import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { LocationStatus, LocationType } from "@/generated/prisma/client";
import { slugify } from "@/lib/auth/validation";
import {
  optionalIntField,
  optionalStringField,
  parsePageParams,
  paginated,
  requireBody,
  searchString,
} from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

const LOCATION_TYPES = new Set(["STATE", "CITY", "AREA", "PINCODE"]);
const locationSelect = {
  id: true,
  type: true,
  name: true,
  slug: true,
  pincode: true,
  status: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  parent: { select: { id: true, type: true, name: true, slug: true } },
  _count: { select: { children: true, providerServiceAreas: true } },
} as const;

export async function listLocations(searchParams: URLSearchParams) {
  const type = searchParams.get("type")?.toUpperCase();
  const status = searchParams.get("status")?.toUpperCase();
  const parentId = searchParams.get("parentId");
  const q = searchString(searchParams);
  const flat = searchParams.get("flat") === "true";

  const where: Record<string, unknown> = {};
  if (type && LOCATION_TYPES.has(type)) where.type = type as LocationType;
  if (status === "ACTIVE" || status === "INACTIVE") where.status = status as LocationStatus;
  if (parentId) where.parentId = parentId;
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { slug: { contains: q, mode: "insensitive" } },
      { pincode: { contains: q } },
    ];
  }

  const orderBy = [{ type: "asc" as const }, { sortOrder: "asc" as const }, { name: "asc" as const }];

  if (flat) {
    const items = await prisma.location.findMany({ where, orderBy, select: locationSelect });
    return { data: items, pagination: null };
  }

  const params = parsePageParams(searchParams);
  const [total, items] = await Promise.all([
    prisma.location.count({ where }),
    prisma.location.findMany({ where, orderBy, skip: params.skip, take: params.take, select: locationSelect }),
  ]);
  return paginated(items, total, params);
}

export async function createLocation(body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const typeValue = String(body.type ?? "").toUpperCase();
  if (!LOCATION_TYPES.has(typeValue)) throw badRequest("type must be STATE, CITY, AREA or PINCODE");
  const type = typeValue as LocationType;

  const name = optionalStringField(body, "name", 160);
  if (!name) throw badRequest("name is required");
  const pincode = optionalStringField(body, "pincode", 12);
  const sortOrder = optionalIntField(body, "sortOrder", { min: 0, max: 100000 });
  const parentId = optionalStringField(body, "parentId", 64);

  if (type === LocationType.PINCODE && !/^\d{6}$/.test(pincode ?? "")) {
    throw badRequest("PINCODE locations require a valid 6-digit pincode");
  }

  let parent: { id: string } | undefined;
  if (parentId) {
    const parentLocation = await prisma.location.findUnique({ where: { id: parentId }, select: { id: true, type: true } });
    if (!parentLocation) throw badRequest("parentId does not reference an existing location");
    const rank: Record<LocationType, number> = { STATE: 0, CITY: 1, AREA: 2, PINCODE: 3 };
    if (rank[parentLocation.type] >= rank[type]) {
      throw badRequest("parentId must reference a higher-level location type");
    }
    parent = { id: parentLocation.id };
  }

  let slug = slugify(type === LocationType.PINCODE ? `pincode-${pincode}` : name);
  const base = slug;
  let attempt = 0;
  for (;;) {
    const existing = await prisma.location.findUnique({ where: { slug }, select: { id: true } });
    if (!existing) break;
    attempt += 1;
    slug = `${base}-${attempt}`;
    if (attempt > 50) throw conflict("Could not generate a unique location slug");
  }

  const maxSort = await prisma.location.aggregate({ _max: { sortOrder: true } });
  return prisma.location.create({
    data: {
      type,
      name,
      slug,
      pincode: type === LocationType.PINCODE ? pincode : pincode ?? null,
      sortOrder: sortOrder ?? (maxSort._max.sortOrder ?? 0) + 1,
      ...(parent ? { parent: { connect: parent } } : {}),
    },
    select: locationSelect,
  });
}

export async function updateLocation(id: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const existing = await prisma.location.findUnique({ where: { id }, select: { id: true, type: true } });
  if (!existing) throw notFound("Location not found");

  const data: Record<string, unknown> = {};
  const name = optionalStringField(body, "name", 160);
  if (name !== undefined) {
    if (!name) throw badRequest("name cannot be empty");
    data.name = name;
  }
  const pincode = optionalStringField(body, "pincode", 12);
  if (pincode !== undefined) data.pincode = pincode;
  const sortOrder = optionalIntField(body, "sortOrder", { min: 0, max: 100000 });
  if (sortOrder !== undefined) data.sortOrder = sortOrder;

  const statusValue = body.status;
  if (statusValue !== undefined) {
    const normalized = String(statusValue).toUpperCase();
    if (normalized !== "ACTIVE" && normalized !== "INACTIVE") {
      throw badRequest("status must be ACTIVE or INACTIVE");
    }
    data.status = normalized as LocationStatus;
  }

  if (body.parentId !== undefined) {
    const parentId = optionalStringField(body, "parentId", 64);
    if (parentId === id) throw badRequest("A location cannot be its own parent");
    if (parentId) {
      const parentLocation = await prisma.location.findUnique({ where: { id: parentId }, select: { id: true, type: true } });
      if (!parentLocation) throw badRequest("parentId does not reference an existing location");
      const rank: Record<LocationType, number> = { STATE: 0, CITY: 1, AREA: 2, PINCODE: 3 };
      if (rank[parentLocation.type] >= rank[existing.type]) {
        throw badRequest("parentId must reference a higher-level location type");
      }
      data.parent = { connect: { id: parentLocation.id } };
    } else {
      data.parent = { disconnect: true };
    }
  }

  const slugValue = optionalStringField(body, "slug", 120);
  if (slugValue !== undefined && slugValue) {
    const slug = slugify(slugValue);
    const clash = await prisma.location.findFirst({ where: { slug, NOT: { id } }, select: { id: true } });
    if (clash) throw conflict("A location with this slug already exists");
    data.slug = slug;
  }

  if (Object.keys(data).length === 0) throw badRequest("No updatable fields provided");

  return prisma.location.update({ where: { id }, data, select: locationSelect });
}
