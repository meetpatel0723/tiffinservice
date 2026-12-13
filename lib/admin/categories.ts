import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { slugify } from "@/lib/auth/validation";
import {
  optionalBoolField,
  optionalIntField,
  optionalStringField,
  parsePageParams,
  paginated,
  requireBody,
  searchString,
} from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

const categorySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  imageUrl: true,
  isActive: true,
  sortOrder: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { foodItems: true, providerFoodCategory: true } },
} as const;

export async function listCategories(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);

  const where: Record<string, unknown> = { deletedAt: null };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { slug: { contains: q, mode: "insensitive" } },
    ];
  }
  const isActiveParam = searchParams.get("isActive");
  if (isActiveParam === "true" || isActiveParam === "false") where.isActive = isActiveParam === "true";

  const orderByParam = searchParams.get("sort");
  const orderBy =
    orderByParam === "name" ? [{ name: "asc" as const }] : [{ sortOrder: "asc" as const }, { name: "asc" as const }];

  const [total, items] = await Promise.all([
    prisma.foodCategory.count({ where }),
    prisma.foodCategory.findMany({
      where,
      orderBy,
      skip: params.skip,
      take: params.take,
      select: categorySelect,
    }),
  ]);
  return paginated(items, total, params);
}

export async function createCategory(body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const name = optionalStringField(body, "name", 120);
  if (!name) throw badRequest("name is required");
  const description = optionalStringField(body, "description", 1000);
  const imageUrl = optionalStringField(body, "imageUrl", 500);
  const isActive = optionalBoolField(body, "isActive");
  const sortOrder = optionalIntField(body, "sortOrder", { min: 0, max: 100000 });

  let slug = slugify(name);
  const base = slug;
  let attempt = 0;
  // Ensure slug uniqueness without exposing internal errors.
  for (;;) {
    const existing = await prisma.foodCategory.findUnique({ where: { slug }, select: { id: true } });
    if (!existing) break;
    attempt += 1;
    slug = `${base}-${attempt}`;
    if (attempt > 50) throw conflict("Could not generate a unique category slug");
  }

  const maxSort = await prisma.foodCategory.aggregate({ _max: { sortOrder: true } });
  return prisma.foodCategory.create({
    data: {
      name,
      slug,
      description: description ?? null,
      imageUrl: imageUrl ?? null,
      isActive: isActive ?? true,
      sortOrder: sortOrder ?? (maxSort._max.sortOrder ?? 0) + 1,
    },
    select: categorySelect,
  });
}

export async function updateCategory(id: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const existing = await prisma.foodCategory.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) throw notFound("Category not found");

  const data: Record<string, unknown> = {};
  const name = optionalStringField(body, "name", 120);
  if (name !== undefined) {
    if (!name) throw badRequest("name cannot be empty");
    data.name = name;
  }
  const slugValue = optionalStringField(body, "slug", 120);
  if (slugValue !== undefined) {
    if (!slugValue) throw badRequest("slug cannot be empty");
    const slug = slugify(slugValue);
    const clash = await prisma.foodCategory.findFirst({ where: { slug, NOT: { id } }, select: { id: true } });
    if (clash) throw conflict("A category with this slug already exists");
    data.slug = slug;
  }
  const description = optionalStringField(body, "description", 1000);
  if (description !== undefined) data.description = description;
  const imageUrl = optionalStringField(body, "imageUrl", 500);
  if (imageUrl !== undefined) data.imageUrl = imageUrl;
  const isActive = optionalBoolField(body, "isActive");
  if (isActive !== undefined) data.isActive = isActive;
  const sortOrder = optionalIntField(body, "sortOrder", { min: 0, max: 100000 });
  if (sortOrder !== undefined) data.sortOrder = sortOrder;

  if (Object.keys(data).length === 0) throw badRequest("No updatable fields provided");

  return prisma.foodCategory.update({ where: { id }, data, select: categorySelect });
}

export async function deleteCategory(id: string) {
  const category = await prisma.foodCategory.findUnique({
    where: { id },
    select: { id: true, deletedAt: true, _count: { select: { foodItems: true } } },
  });
  if (!category || category.deletedAt) throw notFound("Category not found");

  // Never hard-delete a category referenced by food items; soft-delete instead.
  if (category._count.foodItems > 0) {
    const foodItemCount = category._count.foodItems;
    const result = await prisma.foodCategory.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
      select: categorySelect,
    });
    return { ...result, deactivated: true, foodItemCount };
  }

  await prisma.foodCategory.delete({ where: { id } });
  return { id, deleted: true };
}

export async function reorderCategories(body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const items = body.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
    throw badRequest("items must be a non-empty array of { id, sortOrder }");
  }

  const parsed = items.map((item) => {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id) {
      throw badRequest("Each item must include an id");
    }
    const sortOrder = Number(item.sortOrder);
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      throw badRequest("Each item must include a non-negative integer sortOrder");
    }
    return { id: item.id, sortOrder };
  });

  await prisma.$transaction(
    parsed.map((item) =>
      prisma.foodCategory.updateMany({
        where: { id: item.id, deletedAt: null },
        data: { sortOrder: item.sortOrder },
      })
    )
  );
  return { ok: true, updated: parsed.length };
}
