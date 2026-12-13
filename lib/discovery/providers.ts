import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { parsePageParams } from "@/lib/customer/validation";
import type { Prisma } from "@/generated/prisma/client";

export const PUBLIC_PROVIDER_WHERE: Prisma.ProviderBusinessWhereInput = {
  status: "APPROVED",
  isPublished: true,
  deletedAt: null,
};

const PROVIDER_SORTS = new Set(["rating", "name", "newest", "deliveryTime", "price"]);
const MEAL_TYPES = new Set(["BREAKFAST", "LUNCH", "SNACK", "DINNER"]);
const DELIVERY_MODES = new Set(["DELIVERY", "PICKUP", "BOTH"]);

export type ProviderListQuery = {
  search?: string;
  category?: string;
  city?: string;
  pincode?: string;
  mealType?: string;
  deliveryMode?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
};

const providerCardSelect = {
  id: true,
  slug: true,
  businessName: true,
  tagline: true,
  businessType: true,
  city: true,
  state: true,
  pincode: true,
  coverImageUrl: true,
  logoUrl: true,
  deliveryMode: true,
  baseDeliveryFee: true,
  minOrderAmount: true,
  prepTimeMinutes: true,
  avgDeliveryTimeMinutes: true,
  ratingAverage: true,
  totalReviews: true,
  publishedAt: true,
  foodCategories: {
    select: {
      foodCategory: { select: { id: true, name: true, slug: true } },
    },
  },
  serviceAreas: {
    where: { isActive: true },
    select: {
      deliveryAvailable: true,
      deliveryFee: true,
      location: { select: { id: true, name: true, type: true, pincode: true } },
    },
    take: 10,
  },
  availability: {
    select: {
      isOpen: true,
      ordersPaused: true,
      breakfastAvailable: true,
      lunchAvailable: true,
      snackAvailable: true,
      dinnerAvailable: true,
    },
  },
} as const;

function buildProviderWhere(query: ProviderListQuery): Prisma.ProviderBusinessWhereInput {
  const where: Prisma.ProviderBusinessWhereInput = { ...PUBLIC_PROVIDER_WHERE };

  if (query.search) {
    where.OR = [
      { businessName: { contains: query.search, mode: "insensitive" } },
      { tagline: { contains: query.search, mode: "insensitive" } },
      { description: { contains: query.search, mode: "insensitive" } },
      { city: { contains: query.search, mode: "insensitive" } },
    ];
  }

  if (query.category) {
    where.foodCategories = {
      some: { foodCategory: { slug: query.category, isActive: true, deletedAt: null } },
    };
  }

  if (query.city) {
    where.city = { contains: query.city, mode: "insensitive" };
  }

  if (query.pincode) {
    where.AND = [
      {
        OR: [
          { pincode: query.pincode },
          { serviceAreas: { some: { isActive: true, location: { pincode: query.pincode } } } },
        ],
      },
    ];
  }

  if (query.mealType && MEAL_TYPES.has(query.mealType)) {
    const field = {
      BREAKFAST: "breakfastAvailable",
      LUNCH: "lunchAvailable",
      SNACK: "snackAvailable",
      DINNER: "dinnerAvailable",
    }[query.mealType] as "breakfastAvailable" | "lunchAvailable" | "snackAvailable" | "dinnerAvailable";
    where.availability = { is: { isOpen: true, ordersPaused: false, [field]: true } };
  }

  if (query.deliveryMode && DELIVERY_MODES.has(query.deliveryMode)) {
    where.deliveryMode = query.deliveryMode as "DELIVERY" | "PICKUP" | "BOTH";
  }

  return where;
}

function providerOrderBy(sort?: string): Prisma.ProviderBusinessOrderByWithRelationInput[] {
  switch (sort) {
    case "name":
      return [{ businessName: "asc" }];
    case "newest":
      return [{ publishedAt: "desc" }, { createdAt: "desc" }];
    case "deliveryTime":
      return [{ avgDeliveryTimeMinutes: "asc" }];
    case "price":
      return [{ minOrderAmount: "asc" }];
    case "rating":
    default:
      return [{ ratingAverage: "desc" }, { totalReviews: "desc" }];
  }
}

export async function listProviders(query: ProviderListQuery) {
  const where = buildProviderWhere(query);
  const { page = 1, pageSize = 20, skip = 0 } = {
    page: query.page ?? 1,
    pageSize: query.pageSize ?? 20,
    skip: ((query.page ?? 1) - 1) * (query.pageSize ?? 20),
  };

  const [total, providers] = await Promise.all([
    prisma.providerBusiness.count({ where }),
    prisma.providerBusiness.findMany({
      where,
      select: providerCardSelect,
      orderBy: providerOrderBy(query.sort && PROVIDER_SORTS.has(query.sort) ? query.sort : undefined),
      skip,
      take: pageSize,
    }),
  ]);

  return {
    data: providers,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getProvider(idOrSlug: string) {
  const provider = await prisma.providerBusiness.findFirst({
    where: {
      ...PUBLIC_PROVIDER_WHERE,
      OR: [{ id: idOrSlug }, { slug: idOrSlug }],
    },
    select: {
      ...providerCardSelect,
      description: true,
      addressLine1: true,
      addressLine2: true,
      country: true,
      phone: true,
      whatsapp: true,
      establishedYear: true,
      homeCook: true,
      businessHours: {
        orderBy: { dayOfWeek: "asc" },
        select: {
          dayOfWeek: true,
          isOpen: true,
          breakfastStart: true,
          breakfastEnd: true,
          lunchStart: true,
          lunchEnd: true,
          dinnerStart: true,
          dinnerEnd: true,
        },
      },
    },
  });
  if (!provider) throw notFound("Provider not found");
  return provider;
}

export function parseProviderQuery(searchParams: URLSearchParams): ProviderListQuery {
  const sort = searchParams.get("sort") ?? undefined;
  if (sort && !PROVIDER_SORTS.has(sort)) throw badRequest(`Unsupported sort value: ${sort}`);
  const mealType = searchParams.get("mealType") ?? undefined;
  if (mealType && !MEAL_TYPES.has(mealType)) throw badRequest(`Unsupported mealType: ${mealType}`);
  const deliveryMode = searchParams.get("deliveryMode") ?? undefined;
  if (deliveryMode && !DELIVERY_MODES.has(deliveryMode)) throw badRequest(`Unsupported deliveryMode: ${deliveryMode}`);

  const { page, pageSize } = parsePageParams(searchParams);
  return {
    search: searchParams.get("search")?.trim() || searchParams.get("q")?.trim() || undefined,
    category: searchParams.get("category")?.trim() || undefined,
    city: searchParams.get("city")?.trim() || undefined,
    pincode: searchParams.get("pincode")?.trim() || undefined,
    mealType,
    deliveryMode,
    sort,
    page,
    pageSize,
  };
}
