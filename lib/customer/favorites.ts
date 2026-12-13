import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { PUBLIC_PROVIDER_WHERE } from "@/lib/discovery/providers";
import { PUBLIC_FOOD_ITEM_WHERE } from "@/lib/discovery/food";
import type { Prisma } from "@/generated/prisma/client";

const favoriteProviderSelect = {
  id: true,
  createdAt: true,
  providerBusiness: {
    select: {
      id: true,
      slug: true,
      businessName: true,
      tagline: true,
      city: true,
      state: true,
      pincode: true,
      coverImageUrl: true,
      logoUrl: true,
      ratingAverage: true,
      totalReviews: true,
      deliveryMode: true,
      baseDeliveryFee: true,
      minOrderAmount: true,
    },
  },
} as const;

const favoriteFoodItemSelect: Prisma.FoodItemFavoriteSelect = {
  id: true,
  createdAt: true,
  foodItem: {
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      price: true,
      compareAtPrice: true,
      foodType: true,
      availableMealTypes: true,
      isPopular: true,
      isBestSeller: true,
      images: {
        orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
        select: { id: true, url: true, altText: true, isPrimary: true },
        take: 3,
      },
      category: { select: { id: true, name: true, slug: true } },
      providerBusiness: {
        select: { id: true, slug: true, businessName: true, city: true },
      },
    },
  },
} as const;

function parseIdParam(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw badRequest(`${field} is required`);
  return value.trim();
}

export async function listFavoriteProviders(userId: string) {
  return prisma.providerFavorite.findMany({
    where: { userId },
    select: favoriteProviderSelect,
    orderBy: { createdAt: "desc" },
  });
}

export async function addFavoriteProvider(userId: string, providerBusinessId: unknown) {
  const id = parseIdParam(providerBusinessId, "providerBusinessId");
  const provider = await prisma.providerBusiness.findFirst({
    where: { id, ...PUBLIC_PROVIDER_WHERE },
    select: { id: true },
  });
  if (!provider) throw notFound("Provider not found");

  return prisma.providerFavorite.upsert({
    where: { userId_providerBusinessId: { userId, providerBusinessId: id } },
    create: { userId, providerBusinessId: id },
    update: {},
    select: favoriteProviderSelect,
  });
}

export async function removeFavoriteProvider(userId: string, providerBusinessId: unknown) {
  const id = parseIdParam(providerBusinessId, "providerBusinessId");
  const removed = await prisma.providerFavorite.deleteMany({
    where: { userId, providerBusinessId: id },
  });
  return { removed: removed.count > 0 };
}

export async function isFavoriteProvider(userId: string, providerBusinessId: unknown) {
  const id = parseIdParam(providerBusinessId, "providerBusinessId");
  const favorite = await prisma.providerFavorite.findUnique({
    where: { userId_providerBusinessId: { userId, providerBusinessId: id } },
    select: { id: true },
  });
  return { favorited: favorite !== null };
}

export async function listFavoriteFoodItems(userId: string) {
  return prisma.foodItemFavorite.findMany({
    where: { userId },
    select: favoriteFoodItemSelect,
    orderBy: { createdAt: "desc" },
  });
}

export async function addFavoriteFoodItem(userId: string, foodItemId: unknown) {
  const id = parseIdParam(foodItemId, "foodItemId");
  const item = await prisma.foodItem.findFirst({
    where: { id, ...PUBLIC_FOOD_ITEM_WHERE },
    select: { id: true },
  });
  if (!item) throw notFound("Food item not found");

  return prisma.foodItemFavorite.upsert({
    where: { userId_foodItemId: { userId, foodItemId: id } },
    create: { userId, foodItemId: id },
    update: {},
    select: favoriteFoodItemSelect,
  });
}

export async function removeFavoriteFoodItem(userId: string, foodItemId: unknown) {
  const id = parseIdParam(foodItemId, "foodItemId");
  const removed = await prisma.foodItemFavorite.deleteMany({
    where: { userId, foodItemId: id },
  });
  return { removed: removed.count > 0 };
}

export async function isFavoriteFoodItem(userId: string, foodItemId: unknown) {
  const id = parseIdParam(foodItemId, "foodItemId");
  const favorite = await prisma.foodItemFavorite.findUnique({
    where: { userId_foodItemId: { userId, foodItemId: id } },
    select: { id: true },
  });
  return { favorited: favorite !== null };
}
