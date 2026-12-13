import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { getOwnedBusiness } from "@/lib/provider/business";
import {
  parseDailyMenuInput,
  parseMenuItemInput,
  parseWeeklyMenuInput,
  parseWeeklyMenuItemInput,
  toUtcDateOnly,
} from "@/lib/provider/validation";
import { DayOfWeek, MealType, Prisma } from "@/generated/prisma/client";

const menuItemSelect: Prisma.DailyMenuItemSelect = {
  id: true,
  mealType: true,
  sortOrder: true,
  foodItem: {
    select: {
      id: true,
      slug: true,
      name: true,
      price: true,
      foodType: true,
      isAvailable: true,
      isPublished: true,
      images: {
        where: { isPrimary: true },
        take: 1,
        select: { url: true, altText: true },
      },
    },
  },
} as const;

const dailyMenuSelect: Prisma.DailyMenuSelect = {
  id: true,
  date: true,
  breakfastAvailable: true,
  lunchAvailable: true,
  snackAvailable: true,
  dinnerAvailable: true,
  isPublished: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  items: {
    orderBy: [{ mealType: "asc" }, { sortOrder: "asc" }],
    select: menuItemSelect,
  },
} as const;

const weeklyMenuSelect: Prisma.WeeklyMenuSelect = {
  id: true,
  name: true,
  isActive: true,
  effectiveFrom: true,
  effectiveTo: true,
  createdAt: true,
  updatedAt: true,
  items: {
    orderBy: [{ dayOfWeek: "asc" }, { mealType: "asc" }, { sortOrder: "asc" }],
    select: {
      id: true,
      dayOfWeek: true,
      mealType: true,
      sortOrder: true,
      foodItem: {
        select: {
          id: true,
          slug: true,
          name: true,
          price: true,
          foodType: true,
          isAvailable: true,
          isPublished: true,
          images: {
            where: { isPrimary: true },
            take: 1,
            select: { url: true, altText: true },
          },
        },
      },
    },
  },
} as const;

function mealFlagFor(mealType: string) {
  return {
    BREAKFAST: "breakfastAvailable",
    LUNCH: "lunchAvailable",
    SNACK: "snackAvailable",
    DINNER: "dinnerAvailable",
  }[mealType] as "breakfastAvailable" | "lunchAvailable" | "snackAvailable" | "dinnerAvailable";
}

async function assertMenuFoodItem(providerBusinessId: string, foodItemId: string) {
  const item = await prisma.foodItem.findFirst({
    where: { id: foodItemId, providerBusinessId, deletedAt: null },
    select: { id: true, isAvailable: true, isPublished: true },
  });
  if (!item) throw badRequest("Food item does not belong to this business");
  if (!item.isAvailable) throw badRequest("Food item is currently unavailable");
  return item;
}

async function getOwnedDailyMenu(providerBusinessId: string, date: Date) {
  const menu = await prisma.dailyMenu.findFirst({
    where: { providerBusinessId, date },
    select: { id: true, date: true, items: { select: { id: true } } },
  });
  if (!menu) throw notFound("Daily menu not found for this date");
  return menu;
}

async function getOwnedWeeklyMenu(providerBusinessId: string, menuId: string) {
  const menu = await prisma.weeklyMenu.findFirst({
    where: { id: menuId, providerBusinessId },
    select: { id: true, name: true },
  });
  if (!menu) throw notFound("Weekly menu not found");
  return menu;
}

export async function listDailyMenus(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.dailyMenu.findMany({
    where: { providerBusinessId: business.id },
    orderBy: { date: "desc" },
    take: 90,
    select: dailyMenuSelect,
  });
}

export async function getDailyMenu(providerProfileId: string, idOrSlug: string, dateParam: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const date = toUtcDateOnly(dateParam);
  const menu = await prisma.dailyMenu.findFirst({
    where: { providerBusinessId: business.id, date },
    select: dailyMenuSelect,
  });
  if (!menu) throw notFound("Daily menu not found for this date");
  return menu;
}

export async function createDailyMenu(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const input = parseDailyMenuInput(body);
  const date = input.date!;

  const existing = await prisma.dailyMenu.findUnique({
    where: { providerBusinessId_date: { providerBusinessId: business.id, date } },
    select: { id: true },
  });
  if (existing) throw conflict("A daily menu already exists for this date");

  await prisma.dailyMenu.create({
    data: {
      providerBusinessId: business.id,
      date,
      breakfastAvailable: input.breakfastAvailable ?? true,
      lunchAvailable: input.lunchAvailable ?? true,
      snackAvailable: input.snackAvailable ?? true,
      dinnerAvailable: input.dinnerAvailable ?? true,
    },
    select: { id: true },
  });
  return getDailyMenu(providerProfileId, idOrSlug, date.toISOString().slice(0, 10));
}

export async function updateDailyMenu(providerProfileId: string, idOrSlug: string, dateParam: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const date = toUtcDateOnly(dateParam);
  const menu = await getOwnedDailyMenu(business.id, date);
  const input = parseDailyMenuInput(body, true);

  const data: Prisma.DailyMenuUncheckedUpdateInput = {};
  if (input.breakfastAvailable !== undefined) data.breakfastAvailable = input.breakfastAvailable;
  if (input.lunchAvailable !== undefined) data.lunchAvailable = input.lunchAvailable;
  if (input.snackAvailable !== undefined) data.snackAvailable = input.snackAvailable;
  if (input.dinnerAvailable !== undefined) data.dinnerAvailable = input.dinnerAvailable;
  if (Object.keys(data).length === 0) throw badRequest("No supported fields provided");

  // date field in the body cannot move an existing menu; ignore it.
  void menu;
  await prisma.dailyMenu.update({ where: { id: menu.id }, data });
  return getDailyMenu(providerProfileId, idOrSlug, dateParam);
}

export async function setDailyMenuPublished(
  providerProfileId: string,
  idOrSlug: string,
  dateParam: string,
  published: boolean
) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const date = toUtcDateOnly(dateParam);
  const menu = await getOwnedDailyMenu(business.id, date);
  const itemCount = await prisma.dailyMenuItem.count({ where: { dailyMenuId: menu.id } });
  if (published && itemCount === 0) {
    throw badRequest("Cannot publish a daily menu with no items");
  }
  await prisma.dailyMenu.update({
    where: { id: menu.id },
    data: { isPublished: published, publishedAt: published ? new Date() : null },
  });
  return getDailyMenu(providerProfileId, idOrSlug, dateParam);
}

export async function deleteDailyMenu(providerProfileId: string, idOrSlug: string, dateParam: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const date = toUtcDateOnly(dateParam);
  const menu = await getOwnedDailyMenu(business.id, date);
  await prisma.dailyMenu.delete({ where: { id: menu.id } });
  return { ok: true };
}

export async function addDailyMenuItem(providerProfileId: string, idOrSlug: string, dateParam: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const date = toUtcDateOnly(dateParam);
  const menu = await prisma.dailyMenu.findFirst({
    where: { providerBusinessId: business.id, date },
    select: {
      id: true,
      breakfastAvailable: true,
      lunchAvailable: true,
      snackAvailable: true,
      dinnerAvailable: true,
    },
  });
  if (!menu) throw notFound("Daily menu not found for this date");
  const input = parseMenuItemInput(body);

  const foodItem = await assertMenuFoodItem(business.id, input.foodItemId);
  void foodItem;
  if (!menu[mealFlagFor(input.mealType)]) {
    throw badRequest(`This menu does not offer ${input.mealType.toLowerCase()} meals`);
  }

  const duplicate = await prisma.dailyMenuItem.findUnique({
    where: {
      dailyMenuId_mealType_foodItemId: {
        dailyMenuId: menu.id,
        mealType: input.mealType as MealType,
        foodItemId: input.foodItemId,
      },
    },
    select: { id: true },
  });
  if (duplicate) throw conflict("This food item is already on the menu for that meal");

  const item = await prisma.dailyMenuItem.create({
    data: {
      dailyMenuId: menu.id,
      mealType: input.mealType as MealType,
      foodItemId: input.foodItemId,
      sortOrder: input.sortOrder,
    },
    select: { id: true },
  });
  return prisma.dailyMenuItem.findUniqueOrThrow({ where: { id: item.id }, select: menuItemSelect });
}

export async function removeDailyMenuItem(providerProfileId: string, idOrSlug: string, dateParam: string, itemId: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const date = toUtcDateOnly(dateParam);
  const menu = await prisma.dailyMenu.findFirst({
    where: { providerBusinessId: business.id, date },
    select: { id: true },
  });
  if (!menu) throw notFound("Daily menu not found for this date");
  const item = await prisma.dailyMenuItem.findFirst({
    where: { id: itemId, dailyMenuId: menu.id },
    select: { id: true },
  });
  if (!item) throw notFound("Menu item not found");
  await prisma.dailyMenuItem.delete({ where: { id: item.id } });
  return { ok: true };
}

export async function listWeeklyMenus(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.weeklyMenu.findMany({
    where: { providerBusinessId: business.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: weeklyMenuSelect,
  });
}

export async function getWeeklyMenu(providerProfileId: string, idOrSlug: string, menuId: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const menu = await prisma.weeklyMenu.findFirst({
    where: { id: menuId, providerBusinessId: business.id },
    select: weeklyMenuSelect,
  });
  if (!menu) throw notFound("Weekly menu not found");
  return menu;
}

export async function createWeeklyMenu(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const input = parseWeeklyMenuInput(body);
  return prisma.weeklyMenu
    .create({
      data: {
        providerBusinessId: business.id,
        name: input.name!,
        isActive: input.isActive ?? true,
        effectiveFrom: input.effectiveFrom ?? null,
        effectiveTo: input.effectiveTo ?? null,
      },
      select: { id: true },
    })
    .then((menu) => getWeeklyMenu(providerProfileId, idOrSlug, menu.id));
}

export async function updateWeeklyMenu(providerProfileId: string, idOrSlug: string, menuId: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const menu = await getOwnedWeeklyMenu(business.id, menuId);
  const input = parseWeeklyMenuInput(body, true);

  // Validate effective range against stored values when only one bound is provided.
  const existing = await prisma.weeklyMenu.findUniqueOrThrow({
    where: { id: menu.id },
    select: { effectiveFrom: true, effectiveTo: true },
  });
  const effectiveFrom = input.effectiveFrom !== undefined ? input.effectiveFrom : existing.effectiveFrom;
  const effectiveTo = input.effectiveTo !== undefined ? input.effectiveTo : existing.effectiveTo;
  if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
    throw badRequest("effectiveFrom must be on or before effectiveTo");
  }

  const data: Prisma.WeeklyMenuUncheckedUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.effectiveFrom !== undefined) data.effectiveFrom = input.effectiveFrom;
  if (input.effectiveTo !== undefined) data.effectiveTo = input.effectiveTo;
  if (Object.keys(data).length === 0) throw badRequest("No supported fields provided");

  await prisma.weeklyMenu.update({ where: { id: menu.id }, data });
  return getWeeklyMenu(providerProfileId, idOrSlug, menu.id);
}

export async function deleteWeeklyMenu(providerProfileId: string, idOrSlug: string, menuId: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const menu = await getOwnedWeeklyMenu(business.id, menuId);
  await prisma.weeklyMenu.delete({ where: { id: menu.id } });
  return { ok: true };
}

export async function addWeeklyMenuItem(providerProfileId: string, idOrSlug: string, menuId: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const menu = await getOwnedWeeklyMenu(business.id, menuId);
  const input = parseWeeklyMenuItemInput(body);
  await assertMenuFoodItem(business.id, input.foodItemId);

  const duplicate = await prisma.weeklyMenuItem.findUnique({
    where: {
      weeklyMenuId_dayOfWeek_mealType_foodItemId: {
        weeklyMenuId: menu.id,
        dayOfWeek: input.dayOfWeek as DayOfWeek,
        mealType: input.mealType as MealType,
        foodItemId: input.foodItemId,
      },
    },
    select: { id: true },
  });
  if (duplicate) throw conflict("This food item is already on the menu for that day and meal");

  const item = await prisma.weeklyMenuItem.create({
    data: {
      weeklyMenuId: menu.id,
      dayOfWeek: input.dayOfWeek as DayOfWeek,
      mealType: input.mealType as MealType,
      foodItemId: input.foodItemId,
      sortOrder: input.sortOrder,
    },
    select: { id: true },
  });
  return prisma.weeklyMenuItem.findUniqueOrThrow({
    where: { id: item.id },
    select: {
      id: true,
      dayOfWeek: true,
      mealType: true,
      sortOrder: true,
      foodItem: {
        select: { id: true, slug: true, name: true, price: true, foodType: true, isAvailable: true, isPublished: true },
      },
    },
  });
}

export async function removeWeeklyMenuItem(providerProfileId: string, idOrSlug: string, menuId: string, itemId: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const menu = await getOwnedWeeklyMenu(business.id, menuId);
  const item = await prisma.weeklyMenuItem.findFirst({
    where: { id: itemId, weeklyMenuId: menu.id },
    select: { id: true },
  });
  if (!item) throw notFound("Menu item not found");
  await prisma.weeklyMenuItem.delete({ where: { id: item.id } });
  return { ok: true };
}
