import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { slugify } from "@/lib/auth/validation";
import { getOwnedBusiness } from "@/lib/provider/business";
import {
  parseFoodImageInput,
  parseFoodImageUpdateInput,
  parseFoodItemInput,
  type FoodItemInput,
} from "@/lib/provider/validation";
import { FoodType, MealType, Prisma } from "@/generated/prisma/client";

const foodItemSelect: Prisma.FoodItemSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  price: true,
  compareAtPrice: true,
  foodType: true,
  availableMealTypes: true,
  prepTimeMinutes: true,
  isAvailable: true,
  isPublished: true,
  isPopular: true,
  isBestSeller: true,
  sortOrder: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true, slug: true } },
  images: {
    orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
    select: { id: true, url: true, storageKey: true, altText: true, isPrimary: true, sortOrder: true },
  },
  ingredients: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      quantity: true,
      unit: true,
      ingredient: { select: { id: true, name: true, slug: true } },
    },
  },
} as const;

export async function listFoodCategories() {
  return prisma.foodCategory.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true, name: true, slug: true, description: true, imageUrl: true, sortOrder: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function listProviderFoodCategories(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const [assigned, available] = await Promise.all([
    prisma.providerFoodCategory.findMany({
      where: { providerBusinessId: business.id },
      select: {
        foodCategory: {
          select: { id: true, name: true, slug: true, description: true, imageUrl: true, sortOrder: true },
        },
      },
      orderBy: { foodCategory: { sortOrder: "asc" } },
    }),
    prisma.foodCategory.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true, name: true, slug: true, description: true, imageUrl: true, sortOrder: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  const assignedIds = new Set(assigned.map((entry) => entry.foodCategory.id));
  return {
    assigned: assigned.map((entry) => entry.foodCategory),
    available: available.map((category) => ({ ...category, assigned: assignedIds.has(category.id) })),
  };
}

export async function setProviderFoodCategories(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  if (!body || typeof body !== "object" || !Array.isArray((body as { foodCategoryIds?: unknown }).foodCategoryIds)) {
    throw badRequest("foodCategoryIds must be an array");
  }
  const raw = (body as { foodCategoryIds: unknown[] }).foodCategoryIds;
  if (raw.length > 100) throw badRequest("Too many categories");
  const ids = [...new Set(raw.map((id) => String(id).trim()).filter(Boolean))];

  if (ids.length > 0) {
    const categories = await prisma.foodCategory.findMany({
      where: { id: { in: ids }, isActive: true, deletedAt: null },
      select: { id: true },
    });
    const found = new Set(categories.map((category) => category.id));
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length > 0) throw badRequest(`Unknown or inactive categories: ${missing.join(", ")}`);
  }

  await prisma.$transaction(async (tx) => {
    await tx.providerFoodCategory.deleteMany({ where: { providerBusinessId: business.id } });
    if (ids.length > 0) {
      await tx.providerFoodCategory.createMany({
        data: ids.map((foodCategoryId) => ({ providerBusinessId: business.id, foodCategoryId })),
      });
    }
  });

  return listProviderFoodCategories(providerProfileId, idOrSlug);
}

async function assertCategoryAssigned(providerBusinessId: string, categoryId: string) {
  const [category, assigned] = await Promise.all([
    prisma.foodCategory.findFirst({
      where: { id: categoryId, isActive: true, deletedAt: null },
      select: { id: true },
    }),
    prisma.providerFoodCategory.findUnique({
      where: { providerBusinessId_foodCategoryId: { providerBusinessId, foodCategoryId: categoryId } },
      select: { id: true },
    }),
  ]);
  if (!category) throw badRequest("Unknown or inactive food category");
  if (!assigned) throw badRequest("Food category is not assigned to this business; assign it first");
}

async function uniqueFoodItemSlug(providerBusinessId: string, name: string) {
  const base = slugify(name);
  for (let i = 0; i < 6; i += 1) {
    const slug = i === 0 ? base : `${base}-${randomBytes(2).toString("hex")}`;
    const taken = await prisma.foodItem.findFirst({
      where: { providerBusinessId, slug, deletedAt: null },
      select: { id: true },
    });
    if (!taken) return slug;
  }
  throw conflict("Could not generate a unique food item slug");
}

async function getOwnedFoodItem(providerBusinessId: string, idOrSlug: string) {
  const item = await prisma.foodItem.findFirst({
    where: {
      providerBusinessId,
      deletedAt: null,
      OR: [{ id: idOrSlug }, { slug: idOrSlug }],
    },
    select: { id: true, slug: true, name: true },
  });
  if (!item) throw notFound("Food item not found");
  return item;
}

function toFoodItemData(input: FoodItemInput): Prisma.FoodItemUncheckedUpdateInput {
  const data: Prisma.FoodItemUncheckedUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description;
  if (input.categoryId !== undefined) data.categoryId = input.categoryId;
  if (input.price !== undefined) data.price = input.price;
  if (input.compareAtPrice !== undefined) data.compareAtPrice = input.compareAtPrice;
  if (input.foodType !== undefined) data.foodType = input.foodType as FoodType;
  if (input.availableMealTypes !== undefined) data.availableMealTypes = input.availableMealTypes as MealType[];
  if (input.prepTimeMinutes != null) data.prepTimeMinutes = input.prepTimeMinutes;
  if (input.isAvailable !== undefined) data.isAvailable = input.isAvailable;
  if (input.isPublished !== undefined) data.isPublished = input.isPublished;
  if (input.isPopular !== undefined) data.isPopular = input.isPopular;
  if (input.isBestSeller !== undefined) data.isBestSeller = input.isBestSeller;
  if (input.sortOrder != null) data.sortOrder = input.sortOrder;
  return data;
}

async function syncIngredients(
  tx: Prisma.TransactionClient,
  foodItemId: string,
  ingredients: NonNullable<FoodItemInput["ingredients"]>
) {
  await tx.foodItemIngredient.deleteMany({ where: { foodItemId } });
  for (const [index, entry] of ingredients.entries()) {
    let ingredientId = entry.ingredientId;
    if (!ingredientId && entry.name) {
      const slug = slugify(entry.name);
      const ingredient = await tx.ingredient.upsert({
        where: { name: entry.name },
        create: { name: entry.name, slug },
        update: {},
        select: { id: true },
      });
      ingredientId = ingredient.id;
    }
    if (!ingredientId) continue;
    const exists = await tx.ingredient.findUnique({ where: { id: ingredientId }, select: { id: true } });
    if (!exists) throw badRequest(`Unknown ingredient: ${ingredientId}`);
    await tx.foodItemIngredient.create({
      data: {
        foodItemId,
        ingredientId,
        quantity: entry.quantity,
        unit: entry.unit,
        sortOrder: index,
      },
    });
  }
}

export async function listFoodItems(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.foodItem.findMany({
    where: { providerBusinessId: business.id, deletedAt: null },
    select: foodItemSelect,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  });
}

export async function getFoodItem(providerProfileId: string, idOrSlug: string, itemIdOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const item = await prisma.foodItem.findFirst({
    where: {
      providerBusinessId: business.id,
      deletedAt: null,
      OR: [{ id: itemIdOrSlug }, { slug: itemIdOrSlug }],
    },
    select: foodItemSelect,
  });
  if (!item) throw notFound("Food item not found");
  return item;
}

export async function createFoodItem(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const input = parseFoodItemInput(body);
  await assertCategoryAssigned(business.id, input.categoryId!);

  const slug = await uniqueFoodItemSlug(business.id, input.name!);

  return prisma.$transaction(async (tx) => {
    const item = await tx.foodItem.create({
      data: {
        providerBusinessId: business.id,
        slug,
        name: input.name!,
        categoryId: input.categoryId!,
        price: input.price!,
        foodType: input.foodType as FoodType,
        availableMealTypes: input.availableMealTypes as MealType[],
        description: input.description ?? null,
        compareAtPrice: input.compareAtPrice ?? null,
        prepTimeMinutes: input.prepTimeMinutes ?? 15,
        isAvailable: input.isAvailable ?? true,
        isPublished: input.isPublished ?? false,
        isPopular: input.isPopular ?? false,
        isBestSeller: input.isBestSeller ?? false,
        sortOrder: input.sortOrder ?? 0,
      },
      select: { id: true },
    });
    if (input.ingredients) {
      await syncIngredients(tx, item.id, input.ingredients);
    }
    return item.id;
  }).then((id) => getFoodItem(providerProfileId, idOrSlug, id));
}

export async function updateFoodItem(providerProfileId: string, idOrSlug: string, itemIdOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const item = await getOwnedFoodItem(business.id, itemIdOrSlug);
  const input = parseFoodItemInput(body, true);
  if (input.categoryId !== undefined) {
    await assertCategoryAssigned(business.id, input.categoryId);
  }

  const data = toFoodItemData(input);
  delete data.slug;
  delete data.providerBusinessId;
  delete data.deletedAt;
  delete data.createdAt;
  delete data.updatedAt;

  await prisma.$transaction(async (tx) => {
    if (Object.keys(data).length > 0) {
      await tx.foodItem.update({ where: { id: item.id }, data });
    }
    if (input.ingredients !== undefined) {
      await syncIngredients(tx, item.id, input.ingredients);
    }
  });

  return getFoodItem(providerProfileId, idOrSlug, item.id);
}

export async function deleteFoodItem(providerProfileId: string, idOrSlug: string, itemIdOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const item = await getOwnedFoodItem(business.id, itemIdOrSlug);
  await prisma.foodItem.update({
    where: { id: item.id },
    data: { deletedAt: new Date(), isAvailable: false, isPublished: false },
  });
  return { ok: true };
}

async function getOwnedFoodImage(foodItemId: string, imageId: string) {
  const image = await prisma.foodImage.findFirst({
    where: { id: imageId, foodItemId },
    select: { id: true },
  });
  if (!image) throw notFound("Food image not found");
  return image;
}

export async function addFoodImage(providerProfileId: string, idOrSlug: string, itemIdOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const item = await getOwnedFoodItem(business.id, itemIdOrSlug);
  const input = parseFoodImageInput(body);

  return prisma.$transaction(async (tx) => {
    if (input.isPrimary) {
      await tx.foodImage.updateMany({ where: { foodItemId: item.id }, data: { isPrimary: false } });
    }
    return tx.foodImage.create({
      data: {
        foodItemId: item.id,
        url: input.url,
        storageKey: input.storageKey,
        altText: input.altText,
        isPrimary: input.isPrimary,
        sortOrder: input.sortOrder,
      },
      select: { id: true, url: true, storageKey: true, altText: true, isPrimary: true, sortOrder: true },
    });
  });
}

export async function updateFoodImage(
  providerProfileId: string,
  idOrSlug: string,
  itemIdOrSlug: string,
  imageId: string,
  body: unknown
) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const item = await getOwnedFoodItem(business.id, itemIdOrSlug);
  await getOwnedFoodImage(item.id, imageId);
  const input = parseFoodImageUpdateInput(body);

  return prisma.$transaction(async (tx) => {
    if (input.isPrimary === true) {
      await tx.foodImage.updateMany({ where: { foodItemId: item.id, id: { not: imageId } }, data: { isPrimary: false } });
    }
    return tx.foodImage.update({
      where: { id: imageId },
      data: input,
      select: { id: true, url: true, storageKey: true, altText: true, isPrimary: true, sortOrder: true },
    });
  });
}

export async function deleteFoodImage(
  providerProfileId: string,
  idOrSlug: string,
  itemIdOrSlug: string,
  imageId: string
) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const item = await getOwnedFoodItem(business.id, itemIdOrSlug);
  await getOwnedFoodImage(item.id, imageId);
  await prisma.foodImage.delete({ where: { id: imageId } });
  return { ok: true };
}
