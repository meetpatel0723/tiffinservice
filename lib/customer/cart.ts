import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { isRecord, str } from "@/lib/auth/validation";
import {
  DayOfWeek,
  MealType,
  type Prisma,
} from "@/generated/prisma/client";

const MEAL_TYPES = new Set(Object.values(MealType) as string[]);
const MAX_QUANTITY = 99;

const WEEKDAY_BY_UTC_DAY: DayOfWeek[] = [
  DayOfWeek.SUNDAY,
  DayOfWeek.MONDAY,
  DayOfWeek.TUESDAY,
  DayOfWeek.WEDNESDAY,
  DayOfWeek.THURSDAY,
  DayOfWeek.FRIDAY,
  DayOfWeek.SATURDAY,
];

export function toServiceDate(value: unknown): Date {
  const raw = str(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw badRequest("serviceDate must be a valid date in YYYY-MM-DD format");
  }
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    throw badRequest("serviceDate must be a valid date in YYYY-MM-DD format");
  }
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  if (date.getTime() < today.getTime()) {
    throw badRequest("serviceDate cannot be in the past");
  }
  return date;
}

function parseMealType(value: unknown): MealType {
  const mealType = str(value).toUpperCase();
  if (!MEAL_TYPES.has(mealType)) {
    throw badRequest(`mealType must be one of: ${[...MEAL_TYPES].join(", ")}`);
  }
  return mealType as MealType;
}

function parseQuantity(value: unknown, fallback = 1): number {
  if (value === undefined || value === null || value === "") return fallback;
  const quantity = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw badRequest(`quantity must be an integer between 1 and ${MAX_QUANTITY}`);
  }
  return quantity;
}

const cartInclude = {
  items: {
    orderBy: [{ serviceDate: "asc" }, { createdAt: "asc" }],
    include: {
      foodItem: {
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          price: true,
          foodType: true,
          isAvailable: true,
          isPublished: true,
          deletedAt: true,
          providerBusinessId: true,
          images: {
            where: { isPrimary: true },
            select: { url: true },
            take: 1,
          },
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

type CartWithItems = Prisma.CartGetPayload<{ include: typeof cartInclude }>;

function isFoodItemOrderable(item: {
  isAvailable: boolean;
  isPublished: boolean;
  deletedAt: Date | null;
}) {
  return item.isAvailable && item.isPublished && item.deletedAt === null;
}

async function getOrCreateCart(userId: string, tx?: Prisma.TransactionClient) {
  const client = tx ?? prisma;
  return client.cart.upsert({
    where: { userId },
    create: { userId },
    update: {},
    include: cartInclude,
  });
}

function cartSummary(cart: CartWithItems) {
  const items = cart.items.map((item) => {
    const available = isFoodItemOrderable(item.foodItem);
    return {
      id: item.id,
      foodItemId: item.foodItemId,
      name: item.foodItem.name,
      slug: item.foodItem.slug,
      description: item.foodItem.description,
      imageUrl: item.foodItem.images[0]?.url ?? null,
      foodType: item.foodItem.foodType,
      unitPrice: Number(item.foodItem.price),
      quantity: item.quantity,
      mealType: item.mealType,
      serviceDate: item.serviceDate,
      specialInstructions: item.specialInstructions,
      available,
      lineTotal: Number(item.foodItem.price) * item.quantity,
    };
  });

  const providerIds = new Set(
    cart.items.map((item) => item.foodItem.providerBusinessId)
  );
  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const unavailableCount = items.filter((item) => !item.available).length;

  return {
    cartId: cart.id,
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: Math.round(subtotal * 100) / 100,
    unavailableCount,
    providerBusinessIds: [...providerIds],
  };
}

export async function getCart(userId: string) {
  const cart = await prisma.cart.findUnique({ where: { userId }, include: cartInclude });
  if (!cart) {
    return { cartId: null, items: [], itemCount: 0, subtotal: 0, unavailableCount: 0, providerBusinessIds: [] };
  }
  return cartSummary(cart);
}

type OrderableFoodItem = Prisma.FoodItemGetPayload<{
  include: {
    providerBusiness: {
      select: {
        id: true;
        status: true;
        isPublished: true;
        deletedAt: true;
        deliveryMode: true;
        baseDeliveryFee: true;
        minOrderAmount: true;
        prepTimeMinutes: true;
        avgDeliveryTimeMinutes: true;
        availability: true;
      };
    };
  };
}>;

export async function getOrderableFoodItem(
  tx: Prisma.TransactionClient | typeof prisma,
  foodItemId: string
): Promise<OrderableFoodItem> {
  const item = await tx.foodItem.findUnique({
    where: { id: foodItemId },
    include: {
      providerBusiness: {
        select: {
          id: true,
          status: true,
          isPublished: true,
          deletedAt: true,
          deliveryMode: true,
          baseDeliveryFee: true,
          minOrderAmount: true,
          prepTimeMinutes: true,
          avgDeliveryTimeMinutes: true,
          availability: true,
        },
      },
    },
  });
  if (!item || !isFoodItemOrderable(item)) {
    throw badRequest("Food item is not available");
  }
  const business = item.providerBusiness;
  if (
    business.status !== "APPROVED" ||
    !business.isPublished ||
    business.deletedAt !== null
  ) {
    throw badRequest("Provider is not accepting orders");
  }
  return item;
}

export async function assertMenuAvailability(
  tx: Prisma.TransactionClient | typeof prisma,
  params: {
    providerBusinessId: string;
    serviceDate: Date;
    mealType: MealType;
    foodItemId: string;
  }
) {
  const { providerBusinessId, serviceDate, mealType, foodItemId } = params;

  const business = await tx.providerBusiness.findUnique({
    where: { id: providerBusinessId },
    select: {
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
    },
  });
  const availability = business?.availability;
  if (availability) {
    if (!availability.isOpen || availability.ordersPaused) {
      throw badRequest("Provider is not accepting orders for this date");
    }
    const mealFlag =
      mealType === MealType.BREAKFAST
        ? availability.breakfastAvailable
        : mealType === MealType.LUNCH
          ? availability.lunchAvailable
          : mealType === MealType.SNACK
            ? availability.snackAvailable
            : availability.dinnerAvailable;
    if (!mealFlag) {
      throw badRequest(`Provider does not serve ${mealType.toLowerCase()} meals`);
    }
  }

  const unavailable = await tx.providerUnavailableDate.findFirst({
    where: {
      providerBusinessId,
      date: serviceDate,
      OR: [{ mealType: null }, { mealType }],
    },
    select: { id: true },
  });
  if (unavailable) {
    throw badRequest("Provider is unavailable on the selected service date");
  }

  const dailyMenu = await tx.dailyMenu.findFirst({
    where: { providerBusinessId, date: serviceDate, isPublished: true },
    select: { id: true },
  });
  if (dailyMenu) {
    const entry = await tx.dailyMenuItem.findFirst({
      where: { dailyMenuId: dailyMenu.id, mealType, foodItemId },
      select: { id: true },
    });
    if (!entry) {
      throw badRequest("Food item is not on the published menu for the selected date and meal");
    }
    return;
  }

  const dayOfWeek = WEEKDAY_BY_UTC_DAY[serviceDate.getUTCDay()];
  const weeklyScope: Prisma.WeeklyMenuWhereInput = {
    providerBusinessId,
    isActive: true,
    OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: serviceDate } }],
    AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: serviceDate } }] }],
  };
  const coveringMenus = await tx.weeklyMenu.count({ where: weeklyScope });
  if (coveringMenus > 0) {
    const weeklyEntry = await tx.weeklyMenuItem.findFirst({
      where: {
        dayOfWeek,
        mealType,
        foodItemId,
        weeklyMenu: weeklyScope,
      },
      select: { id: true },
    });
    if (!weeklyEntry) {
      throw badRequest("Food item is not on the menu for the selected date and meal");
    }
  }
  // When no published menu covers this date, the item is orderable as long as
  // the food item itself supports the requested meal type.
}

export function assertMealTypeSupported(item: { availableMealTypes: MealType[] }, mealType: MealType) {
  if (item.availableMealTypes.length > 0 && !item.availableMealTypes.includes(mealType)) {
    throw badRequest(`Food item does not support ${mealType.toLowerCase()} meals`);
  }
}

export async function addCartItem(userId: string, body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const foodItemId = str(body.foodItemId);
  if (!foodItemId) throw badRequest("foodItemId is required");
  const mealType = parseMealType(body.mealType);
  const serviceDate = toServiceDate(body.serviceDate);
  const quantity = parseQuantity(body.quantity);
  const specialInstructions =
    body.specialInstructions === undefined || body.specialInstructions === null
      ? null
      : str(body.specialInstructions).slice(0, 500) || null;

  return prisma.$transaction(async (tx) => {
    const foodItem = await getOrderableFoodItem(tx, foodItemId);
    assertMealTypeSupported(foodItem, mealType);
    await assertMenuAvailability(tx, {
      providerBusinessId: foodItem.providerBusinessId,
      serviceDate,
      mealType,
      foodItemId,
    });

    const cart = await getOrCreateCart(userId, tx);

    // Single-provider carts only: reject items from a different provider.
    const existingProviderIds = new Set(
      cart.items.map((item) => item.foodItem.providerBusinessId)
    );
    if (existingProviderIds.size > 0 && !existingProviderIds.has(foodItem.providerBusinessId)) {
      throw badRequest("Cart already contains items from a different provider");
    }

    const existing = cart.items.find(
      (item) =>
        item.foodItemId === foodItemId &&
        item.mealType === mealType &&
        item.serviceDate.getTime() === serviceDate.getTime()
    );

    if (existing) {
      const newQuantity = existing.quantity + quantity;
      if (newQuantity > MAX_QUANTITY) {
        throw badRequest(`Quantity cannot exceed ${MAX_QUANTITY}`);
      }
      const updated = await tx.cartItem.update({
        where: { id: existing.id },
        data: {
          quantity: newQuantity,
          unitPrice: foodItem.price,
          ...(specialInstructions !== null ? { specialInstructions } : {}),
        },
      });
      const refreshed = await tx.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: cartInclude,
      });
      return { item: updated, cart: cartSummary(refreshed) };
    }

    const item = await tx.cartItem.create({
      data: {
        cartId: cart.id,
        foodItemId,
        quantity,
        mealType,
        serviceDate,
        unitPrice: foodItem.price,
        specialInstructions,
      },
    });
    const refreshed = await tx.cart.findUniqueOrThrow({
      where: { id: cart.id },
      include: cartInclude,
    });
    return { item, cart: cartSummary(refreshed) };
  });
}

async function getOwnedCartItem(userId: string, itemId: string) {
  const item = await prisma.cartItem.findFirst({
    where: { id: itemId, cart: { userId } },
    select: { id: true, cartId: true },
  });
  if (!item) throw notFound("Cart item not found");
  return item;
}

export async function updateCartItem(userId: string, itemId: string, body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  await getOwnedCartItem(userId, itemId);

  const data: Prisma.CartItemUpdateInput = {};
  if (body.quantity !== undefined) {
    data.quantity = parseQuantity(body.quantity);
  }
  if (body.specialInstructions !== undefined) {
    data.specialInstructions =
      body.specialInstructions === null
        ? null
        : str(body.specialInstructions).slice(0, 500) || null;
  }
  if (Object.keys(data).length === 0) throw badRequest("No supported fields provided");

  await prisma.cartItem.update({ where: { id: itemId }, data });
  return getCart(userId);
}

export async function removeCartItem(userId: string, itemId: string) {
  await getOwnedCartItem(userId, itemId);
  await prisma.cartItem.delete({ where: { id: itemId } });
  return getCart(userId);
}

export async function clearCart(userId: string) {
  await prisma.cart.deleteMany({ where: { userId } });
  return { ok: true };
}

export function generateOrderNumber() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = randomBytes(3).toString("hex").toUpperCase();
  return `TW-${stamp}-${rand}`;
}
