import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { parsePageParams } from "@/lib/customer/validation";
import { PUBLIC_PROVIDER_WHERE } from "@/lib/discovery/providers";
import type { Prisma } from "@/generated/prisma/client";

const FOOD_SORTS = new Set(["price", "name", "newest", "popular"]);
const MEAL_TYPES = new Set(["BREAKFAST", "LUNCH", "SNACK", "DINNER"]);
const FOOD_TYPES = new Set(["VEG", "JAIN", "NON_VEG", "EGG"]);

const eligibleProviderFilter: Prisma.FoodItemWhereInput = {
  providerBusiness: { is: PUBLIC_PROVIDER_WHERE },
};

export const PUBLIC_FOOD_ITEM_WHERE: Prisma.FoodItemWhereInput = {
  isPublished: true,
  isAvailable: true,
  deletedAt: null,
  ...eligibleProviderFilter,
};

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
  isPopular: true,
  isBestSeller: true,
  sortOrder: true,
  images: {
    orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
    select: { id: true, url: true, altText: true, isPrimary: true },
    take: 5,
  },
  category: { select: { id: true, name: true, slug: true } },
  providerBusiness: {
    select: {
      id: true,
      slug: true,
      businessName: true,
      city: true,
      ratingAverage: true,
      deliveryMode: true,
    },
  },
} as const;

export async function listFoodCategories() {
  return prisma.foodCategory.findMany({
    where: { isActive: true, deletedAt: null },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      imageUrl: true,
      sortOrder: true,
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function getFoodCategory(slug: string) {
  const category = await prisma.foodCategory.findFirst({
    where: { slug, isActive: true, deletedAt: null },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      imageUrl: true,
      sortOrder: true,
    },
  });
  if (!category) throw notFound("Food category not found");
  return category;
}

export type FoodItemQuery = {
  search?: string;
  category?: string;
  categoryId?: string;
  providerBusinessId?: string;
  foodType?: string;
  mealType?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
};

function buildFoodItemWhere(query: FoodItemQuery): Prisma.FoodItemWhereInput {
  const where: Prisma.FoodItemWhereInput = { ...PUBLIC_FOOD_ITEM_WHERE };

  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: "insensitive" } },
      { description: { contains: query.search, mode: "insensitive" } },
    ];
  }
  if (query.category) {
    where.category = { slug: query.category, isActive: true, deletedAt: null };
  }
  if (query.categoryId) {
    where.categoryId = query.categoryId;
  }
  if (query.providerBusinessId) {
    where.providerBusinessId = query.providerBusinessId;
  }
  if (query.foodType && FOOD_TYPES.has(query.foodType)) {
    where.foodType = query.foodType as "VEG" | "JAIN" | "NON_VEG" | "EGG";
  }
  if (query.mealType && MEAL_TYPES.has(query.mealType)) {
    where.availableMealTypes = { has: query.mealType as "BREAKFAST" | "LUNCH" | "SNACK" | "DINNER" };
  }

  return where;
}

function foodItemOrderBy(sort?: string): Prisma.FoodItemOrderByWithRelationInput[] {
  switch (sort) {
    case "price":
      return [{ price: "asc" }];
    case "name":
      return [{ name: "asc" }];
    case "popular":
      return [{ isPopular: "desc" }, { isBestSeller: "desc" }, { sortOrder: "asc" }];
    case "newest":
      return [{ createdAt: "desc" }];
    default:
      return [{ sortOrder: "asc" }, { createdAt: "desc" }];
  }
}

export async function listFoodItems(query: FoodItemQuery) {
  const where = buildFoodItemWhere(query);
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;

  const [total, items] = await Promise.all([
    prisma.foodItem.count({ where }),
    prisma.foodItem.findMany({
      where,
      select: foodItemSelect,
      orderBy: foodItemOrderBy(query.sort && FOOD_SORTS.has(query.sort) ? query.sort : undefined),
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    data: items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getFoodItem(idOrSlug: string, providerBusinessId?: string) {
  const item = await prisma.foodItem.findFirst({
    where: {
      ...PUBLIC_FOOD_ITEM_WHERE,
      ...(providerBusinessId ? { providerBusinessId } : {}),
      OR: [{ id: idOrSlug }, { slug: idOrSlug }],
    },
    select: {
      ...foodItemSelect,
      ingredients: {
        orderBy: { sortOrder: "asc" },
        select: {
          quantity: true,
          unit: true,
          ingredient: { select: { id: true, name: true, slug: true } },
        },
      },
    },
  });
  if (!item) throw notFound("Food item not found");
  return item;
}

export function parseFoodItemQuery(searchParams: URLSearchParams): FoodItemQuery {
  const sort = searchParams.get("sort") ?? undefined;
  if (sort && !FOOD_SORTS.has(sort)) throw badRequest(`Unsupported sort value: ${sort}`);
  const mealType = searchParams.get("mealType") ?? undefined;
  if (mealType && !MEAL_TYPES.has(mealType)) throw badRequest(`Unsupported mealType: ${mealType}`);
  const foodType = searchParams.get("foodType") ?? undefined;
  if (foodType && !FOOD_TYPES.has(foodType)) throw badRequest(`Unsupported foodType: ${foodType}`);

  const { page, pageSize } = parsePageParams(searchParams);
  return {
    search: searchParams.get("search")?.trim() || searchParams.get("q")?.trim() || undefined,
    category: searchParams.get("category")?.trim() || undefined,
    categoryId: searchParams.get("categoryId")?.trim() || undefined,
    providerBusinessId: searchParams.get("providerBusinessId")?.trim() || undefined,
    foodType,
    mealType,
    sort,
    page,
    pageSize,
  };
}

const menuFoodItemSelect: Prisma.FoodItemSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  price: true,
  compareAtPrice: true,
  foodType: true,
  availableMealTypes: true,
  prepTimeMinutes: true,
  isPopular: true,
  isBestSeller: true,
  images: {
    orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
    select: { id: true, url: true, altText: true, isPrimary: true },
    take: 3,
  },
  category: { select: { id: true, name: true, slug: true } },
} as const;

function toUtcDateOnly(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw badRequest("Invalid date, expected YYYY-MM-DD");
  return date;
}

export async function getProviderMenu(idOrSlug: string, dateParam?: string) {
  const provider = await prisma.providerBusiness.findFirst({
    where: { ...PUBLIC_PROVIDER_WHERE, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    select: { id: true, slug: true, businessName: true },
  });
  if (!provider) throw notFound("Provider not found");

  const date = dateParam ? toUtcDateOnly(dateParam) : new Date();
  date.setUTCHours(0, 0, 0, 0);

  const [dailyMenu, weeklyMenus] = await Promise.all([
    prisma.dailyMenu.findFirst({
      where: { providerBusinessId: provider.id, date, isPublished: true },
      select: {
        id: true,
        date: true,
        breakfastAvailable: true,
        lunchAvailable: true,
        snackAvailable: true,
        dinnerAvailable: true,
        publishedAt: true,
        items: {
          orderBy: [{ mealType: "asc" }, { sortOrder: "asc" }],
          select: {
            id: true,
            mealType: true,
            sortOrder: true,
            foodItem: {
              select: {
                ...menuFoodItemSelect,
                isPublished: true,
                isAvailable: true,
                deletedAt: true,
              },
            },
          },
        },
      },
    }),
    prisma.weeklyMenu.findMany({
      where: {
        providerBusinessId: provider.id,
        isActive: true,
        OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: date } }],
        AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }] }],
      },
      select: {
        id: true,
        name: true,
        effectiveFrom: true,
        effectiveTo: true,
        items: {
          orderBy: [{ dayOfWeek: "asc" }, { mealType: "asc" }, { sortOrder: "asc" }],
          select: {
            id: true,
            dayOfWeek: true,
            mealType: true,
            sortOrder: true,
            foodItem: {
              select: {
                ...menuFoodItemSelect,
                isPublished: true,
                isAvailable: true,
                deletedAt: true,
              },
            },
          },
        },
      },
    }),
  ]);

  const isPublicItem = (item: { isPublished: boolean; isAvailable: boolean; deletedAt: Date | null }) =>
    item.isPublished && item.isAvailable && item.deletedAt === null;

  const stripFlags = <T extends { isPublished: boolean; isAvailable: boolean; deletedAt: Date | null }>(
    item: T
  ) => {
    const { isPublished, isAvailable, deletedAt, ...rest } = item;
    void isPublished;
    void isAvailable;
    void deletedAt;
    return rest;
  };

  return {
    provider: { id: provider.id, slug: provider.slug, businessName: provider.businessName },
    date: date.toISOString().slice(0, 10),
    daily: dailyMenu
      ? {
          ...dailyMenu,
          items: dailyMenu.items
            .filter((entry) => isPublicItem(entry.foodItem))
            .map((entry) => ({ ...entry, foodItem: stripFlags(entry.foodItem) })),
        }
      : null,
    weekly: weeklyMenus.map((menu) => ({
      ...menu,
      items: menu.items
        .filter((entry) => isPublicItem(entry.foodItem))
        .map((entry) => ({ ...entry, foodItem: stripFlags(entry.foodItem) })),
    })),
  };
}
