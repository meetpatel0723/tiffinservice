import { isRecord, isValidPhone, normalizePhone, str } from "@/lib/auth/validation";
import { badRequest } from "@/lib/auth/errors";

export const BUSINESS_TYPES = new Set(["HOME_KITCHEN", "CLOUD_KITCHEN", "RESTAURANT", "CATERER"]);
export const DELIVERY_MODES = new Set(["DELIVERY", "PICKUP", "BOTH"]);
export const DAYS_OF_WEEK = new Set([
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
]);
export const MEAL_TYPES = new Set(["BREAKFAST", "LUNCH", "SNACK", "DINNER"]);
export const FOOD_TYPES = new Set(["VEG", "JAIN", "NON_VEG", "EGG"]);
export const FULFILLMENT_MODES = new Set(["DELIVERY", "PICKUP"]);
export const PLAN_DURATIONS = new Set(["WEEKLY", "MONTHLY", "CUSTOM"]);
export const DOCUMENT_TYPES = new Set(["FSSAI", "PAN", "GST", "AADHAAR", "ADDRESS_PROOF", "OTHER"]);

export type ProviderProfileInput = {
  name?: string;
  avatarUrl?: string | null;
  displayName?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
};

function optionalString(value: unknown, field: string, max = 300) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw badRequest(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return trimmed || null;
}

function requiredString(value: unknown, field: string, max = 300) {
  const result = optionalString(value, field, max);
  if (!result) throw badRequest(`${field} is required`);
  return result;
}

function optionalPhone(value: unknown, field: string) {
  const phone = optionalString(value, field, 20);
  if (!phone) return null;
  const normalized = normalizePhone(phone);
  if (!isValidPhone(normalized)) throw badRequest(`Enter a valid 10-digit mobile number for ${field}`);
  return normalized;
}

function optionalCoordinate(value: unknown, field: string) {
  if (value === undefined || value === null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) throw badRequest(`${field} must be a number`);
  return num;
}

function optionalMoney(value: unknown, field: string) {
  if (value === undefined || value === null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) throw badRequest(`${field} must be a non-negative number`);
  if (num > 9999999999.99) throw badRequest(`${field} is too large`);
  return Math.round(num * 100) / 100;
}

function requiredMoney(value: unknown, field: string) {
  const result = optionalMoney(value, field);
  if (result === null) throw badRequest(`${field} is required`);
  return result;
}

function optionalInt(value: unknown, field: string, min: number, max: number) {
  if (value === undefined || value === null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw badRequest(`${field} must be an integer between ${min} and ${max}`);
  }
  return num;
}

function optionalBool(value: unknown, field: string) {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw badRequest(`${field} must be a boolean`);
  return value;
}

function optionalEnum(value: unknown, field: string, allowed: Set<string>) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !allowed.has(value)) {
    throw badRequest(`${field} must be one of: ${[...allowed].join(", ")}`);
  }
  return value;
}

function optionalEnumArray(value: unknown, field: string, allowed: Set<string>) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw badRequest(`${field} must be an array`);
  const result = value.map((item) => {
    if (typeof item !== "string" || !allowed.has(item)) {
      throw badRequest(`${field} contains an invalid value`);
    }
    return item;
  });
  return [...new Set(result)];
}

function optionalUrl(value: unknown, field: string, max = 1000) {
  const url = optionalString(value, field, max);
  if (url && !/^https?:\/\//i.test(url)) throw badRequest(`${field} must be a valid URL`);
  return url;
}

function optionalDateOnly(value: unknown, field: string) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))) {
    throw badRequest(`${field} must be a valid date (YYYY-MM-DD)`);
  }
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

export function toUtcDateOnly(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw badRequest("Invalid date, expected YYYY-MM-DD");
  return date;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function optionalTime(value: unknown, field: string) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !TIME_RE.test(value)) {
    throw badRequest(`${field} must be a valid time in HH:MM format`);
  }
  return value;
}

function checkTimePair(start: string | null, end: string | null, day: string, meal: string) {
  if ((start === null) !== (end === null)) {
    throw badRequest(`${day} ${meal} requires both start and end times`);
  }
  if (start !== null && end !== null && start >= end) {
    throw badRequest(`${day} ${meal} end time must be after start time`);
  }
}

export function parseProviderProfileInput(body: unknown): ProviderProfileInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: ProviderProfileInput = {};

  if (body.name !== undefined) {
    const name = str(body.name);
    if (name.length < 2 || name.length > 120) throw badRequest("Name must be 2-120 characters");
    input.name = name;
  }
  if (body.avatarUrl !== undefined) {
    input.avatarUrl = optionalUrl(body.avatarUrl, "Avatar URL", 500);
  }
  if (body.displayName !== undefined) {
    input.displayName = optionalString(body.displayName, "Display name", 120);
  }
  if (body.phone !== undefined) {
    input.phone = optionalPhone(body.phone, "phone");
  }
  if (body.whatsapp !== undefined) {
    input.whatsapp = optionalPhone(body.whatsapp, "whatsapp");
  }

  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export type BusinessInput = {
  businessName?: string;
  slug?: string;
  tagline?: string | null;
  description?: string | null;
  businessType?: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  phone?: string | null;
  whatsapp?: string | null;
  coverImageUrl?: string | null;
  logoUrl?: string | null;
  deliveryMode?: string;
  baseDeliveryFee?: number | null;
  minOrderAmount?: number | null;
  prepTimeMinutes?: number | null;
  avgDeliveryTimeMinutes?: number | null;
  establishedYear?: number | null;
  homeCook?: boolean;
};

export function parseBusinessInput(body: unknown, partial = false): BusinessInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: BusinessInput = {};

  if (body.businessName !== undefined) {
    const name = requiredString(body.businessName, "Business name", 160);
    if (name.length < 2) throw badRequest("Business name must be at least 2 characters");
    input.businessName = name;
  }
  if (body.tagline !== undefined) input.tagline = optionalString(body.tagline, "Tagline", 200);
  if (body.description !== undefined) input.description = optionalString(body.description, "Description", 5000);
  if (body.businessType !== undefined) {
    const value = optionalEnum(body.businessType, "businessType", BUSINESS_TYPES);
    if (value === undefined) throw badRequest("businessType is required");
    input.businessType = value;
  }
  if (body.addressLine1 !== undefined) input.addressLine1 = optionalString(body.addressLine1, "Address line 1", 300);
  if (body.addressLine2 !== undefined) input.addressLine2 = optionalString(body.addressLine2, "Address line 2", 300);
  if (body.city !== undefined) input.city = optionalString(body.city, "City", 120);
  if (body.state !== undefined) input.state = optionalString(body.state, "State", 120);
  if (body.pincode !== undefined) {
    const pincode = optionalString(body.pincode, "Pincode", 20);
    if (pincode && !/^\d{6}$/.test(pincode)) throw badRequest("Pincode must be a 6-digit number");
    input.pincode = pincode;
  }
  if (body.country !== undefined) input.country = optionalString(body.country, "Country", 80) ?? "India";
  if (body.latitude !== undefined) {
    const lat = optionalCoordinate(body.latitude, "Latitude");
    if (lat !== null && (lat < -90 || lat > 90)) throw badRequest("Latitude must be between -90 and 90");
    input.latitude = lat;
  }
  if (body.longitude !== undefined) {
    const lng = optionalCoordinate(body.longitude, "Longitude");
    if (lng !== null && (lng < -180 || lng > 180)) throw badRequest("Longitude must be between -180 and 180");
    input.longitude = lng;
  }
  if (body.phone !== undefined) input.phone = optionalPhone(body.phone, "phone");
  if (body.whatsapp !== undefined) input.whatsapp = optionalPhone(body.whatsapp, "whatsapp");
  if (body.coverImageUrl !== undefined) input.coverImageUrl = optionalUrl(body.coverImageUrl, "Cover image URL");
  if (body.logoUrl !== undefined) input.logoUrl = optionalUrl(body.logoUrl, "Logo URL");
  if (body.deliveryMode !== undefined) {
    const value = optionalEnum(body.deliveryMode, "deliveryMode", DELIVERY_MODES);
    if (value === undefined) throw badRequest("deliveryMode is required");
    input.deliveryMode = value;
  }
  if (body.baseDeliveryFee !== undefined) input.baseDeliveryFee = optionalMoney(body.baseDeliveryFee, "baseDeliveryFee");
  if (body.minOrderAmount !== undefined) input.minOrderAmount = optionalMoney(body.minOrderAmount, "minOrderAmount");
  if (body.prepTimeMinutes !== undefined) input.prepTimeMinutes = optionalInt(body.prepTimeMinutes, "prepTimeMinutes", 0, 1440);
  if (body.avgDeliveryTimeMinutes !== undefined) {
    input.avgDeliveryTimeMinutes = optionalInt(body.avgDeliveryTimeMinutes, "avgDeliveryTimeMinutes", 0, 1440);
  }
  if (body.establishedYear !== undefined) {
    const year = optionalInt(body.establishedYear, "establishedYear", 1900, new Date().getFullYear());
    input.establishedYear = year;
  }
  if (body.homeCook !== undefined) {
    const flag = optionalBool(body.homeCook, "homeCook");
    if (flag !== undefined) input.homeCook = flag;
  }

  if (!partial && (!input.businessName || !input.businessType || !input.addressLine1 || !input.city || !input.pincode)) {
    throw badRequest("businessName, businessType, addressLine1, city and pincode are required");
  }
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export type ServiceAreaInput = {
  locationId: string;
  deliveryAvailable?: boolean;
  deliveryFee?: number | null;
  minOrderAmount?: number | null;
  isActive?: boolean;
};

export function parseServiceAreasInput(body: unknown): ServiceAreaInput[] {
  if (!isRecord(body) || !Array.isArray(body.serviceAreas)) {
    throw badRequest("serviceAreas must be an array");
  }
  if (body.serviceAreas.length > 100) throw badRequest("Too many service areas");
  return body.serviceAreas.map((entry, index) => {
    if (!isRecord(entry)) throw badRequest(`serviceAreas[${index}] must be an object`);
    const locationId = str(entry.locationId);
    if (!locationId) throw badRequest(`serviceAreas[${index}].locationId is required`);
    const area: ServiceAreaInput = { locationId };
    const deliveryAvailable = optionalBool(entry.deliveryAvailable, `serviceAreas[${index}].deliveryAvailable`);
    if (deliveryAvailable !== undefined) area.deliveryAvailable = deliveryAvailable;
    if (entry.deliveryFee !== undefined) area.deliveryFee = optionalMoney(entry.deliveryFee, `serviceAreas[${index}].deliveryFee`);
    if (entry.minOrderAmount !== undefined) {
      area.minOrderAmount = optionalMoney(entry.minOrderAmount, `serviceAreas[${index}].minOrderAmount`);
    }
    const isActive = optionalBool(entry.isActive, `serviceAreas[${index}].isActive`);
    if (isActive !== undefined) area.isActive = isActive;
    return area;
  });
}

export type BusinessHoursInput = {
  dayOfWeek: string;
  isOpen?: boolean;
  breakfastStart?: string | null;
  breakfastEnd?: string | null;
  lunchStart?: string | null;
  lunchEnd?: string | null;
  dinnerStart?: string | null;
  dinnerEnd?: string | null;
};

export function parseBusinessHoursInput(body: unknown): BusinessHoursInput[] {
  if (!isRecord(body) || !Array.isArray(body.hours)) {
    throw badRequest("hours must be an array of day schedules");
  }
  if (body.hours.length === 0 || body.hours.length > 7) throw badRequest("hours must contain 1-7 days");
  const seen = new Set<string>();
  return body.hours.map((entry, index) => {
    if (!isRecord(entry)) throw badRequest(`hours[${index}] must be an object`);
    const day = str(entry.dayOfWeek).toUpperCase();
    if (!DAYS_OF_WEEK.has(day)) throw badRequest(`hours[${index}].dayOfWeek is invalid`);
    if (seen.has(day)) throw badRequest(`Duplicate hours entry for ${day}`);
    seen.add(day);

    const parsed: BusinessHoursInput = { dayOfWeek: day };
    const isOpen = optionalBool(entry.isOpen, `hours[${index}].isOpen`);
    if (isOpen !== undefined) parsed.isOpen = isOpen;

    const pairs = [
      ["breakfast", "Breakfast"],
      ["lunch", "Lunch"],
      ["dinner", "Dinner"],
    ] as const;
    for (const [key, label] of pairs) {
      const start = optionalTime(entry[`${key}Start`], `hours[${index}].${key}Start`);
      const end = optionalTime(entry[`${key}End`], `hours[${index}].${key}End`);
      checkTimePair(start, end, day, label);
      parsed[`${key}Start` as const] = start;
      parsed[`${key}End` as const] = end;
    }
    return parsed;
  });
}

export type AvailabilityInput = {
  isOpen?: boolean;
  ordersPaused?: boolean;
  breakfastAvailable?: boolean;
  lunchAvailable?: boolean;
  snackAvailable?: boolean;
  dinnerAvailable?: boolean;
  maxOrdersPerDay?: number | null;
  maxOrdersPerSlot?: number | null;
  prepBufferMinutes?: number | null;
};

export function parseAvailabilityInput(body: unknown): AvailabilityInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: AvailabilityInput = {};
  const flags = [
    "isOpen",
    "ordersPaused",
    "breakfastAvailable",
    "lunchAvailable",
    "snackAvailable",
    "dinnerAvailable",
  ] as const;
  for (const flag of flags) {
    const value = optionalBool(body[flag], flag);
    if (value !== undefined) input[flag] = value;
  }
  if (body.maxOrdersPerDay !== undefined) input.maxOrdersPerDay = optionalInt(body.maxOrdersPerDay, "maxOrdersPerDay", 0, 100000);
  if (body.maxOrdersPerSlot !== undefined) input.maxOrdersPerSlot = optionalInt(body.maxOrdersPerSlot, "maxOrdersPerSlot", 0, 10000);
  if (body.prepBufferMinutes !== undefined) {
    input.prepBufferMinutes = optionalInt(body.prepBufferMinutes, "prepBufferMinutes", 0, 1440);
  }
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export function parseUnavailableDateInput(body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const date = optionalDateOnly(body.date, "date");
  if (!date) throw badRequest("date is required (YYYY-MM-DD)");
  const mealType = optionalEnum(body.mealType, "mealType", MEAL_TYPES);
  return {
    date,
    mealType: mealType ?? null,
    reason: optionalString(body.reason, "reason", 300),
  };
}

export type FoodItemInput = {
  name?: string;
  slug?: string;
  description?: string | null;
  categoryId?: string;
  price?: number;
  compareAtPrice?: number | null;
  foodType?: string;
  availableMealTypes?: string[];
  prepTimeMinutes?: number | null;
  isAvailable?: boolean;
  isPublished?: boolean;
  isPopular?: boolean;
  isBestSeller?: boolean;
  sortOrder?: number | null;
  ingredients?: Array<{ name?: string; ingredientId?: string; quantity?: string | null; unit?: string | null }>;
};

export function parseFoodItemInput(body: unknown, partial = false): FoodItemInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: FoodItemInput = {};

  if (body.name !== undefined) {
    const name = requiredString(body.name, "Name", 160);
    if (name.length < 2) throw badRequest("Name must be at least 2 characters");
    input.name = name;
  }
  if (body.description !== undefined) input.description = optionalString(body.description, "Description", 5000);
  if (body.categoryId !== undefined) {
    const categoryId = str(body.categoryId);
    if (!categoryId) throw badRequest("categoryId is required");
    input.categoryId = categoryId;
  }
  if (body.price !== undefined) input.price = requiredMoney(body.price, "price");
  if (body.price !== undefined && input.price === 0) throw badRequest("price must be greater than 0");
  if (body.compareAtPrice !== undefined) {
    const compareAt = optionalMoney(body.compareAtPrice, "compareAtPrice");
    if (compareAt !== null && input.price !== undefined && compareAt <= input.price) {
      throw badRequest("compareAtPrice must be greater than price");
    }
    input.compareAtPrice = compareAt;
  }
  if (body.foodType !== undefined) {
    const value = optionalEnum(body.foodType, "foodType", FOOD_TYPES);
    if (value === undefined) throw badRequest("foodType is required");
    input.foodType = value;
  }
  if (body.availableMealTypes !== undefined) {
    const value = optionalEnumArray(body.availableMealTypes, "availableMealTypes", MEAL_TYPES);
    if (!value || value.length === 0) throw badRequest("availableMealTypes must contain at least one meal type");
    input.availableMealTypes = value;
  }
  if (body.prepTimeMinutes !== undefined) input.prepTimeMinutes = optionalInt(body.prepTimeMinutes, "prepTimeMinutes", 0, 1440);
  for (const flag of ["isAvailable", "isPublished", "isPopular", "isBestSeller"] as const) {
    const value = optionalBool(body[flag], flag);
    if (value !== undefined) input[flag] = value;
  }
  if (body.sortOrder !== undefined) input.sortOrder = optionalInt(body.sortOrder, "sortOrder", 0, 100000);
  if (body.ingredients !== undefined) {
    if (!Array.isArray(body.ingredients)) throw badRequest("ingredients must be an array");
    if (body.ingredients.length > 100) throw badRequest("Too many ingredients");
    input.ingredients = body.ingredients.map((entry, index) => {
      if (!isRecord(entry)) throw badRequest(`ingredients[${index}] must be an object`);
      const ingredient: { name?: string; ingredientId?: string; quantity?: string | null; unit?: string | null } = {};
      if (entry.name !== undefined) ingredient.name = requiredString(entry.name, `ingredients[${index}].name`, 120);
      if (entry.ingredientId !== undefined) ingredient.ingredientId = str(entry.ingredientId) || undefined;
      if (!ingredient.name && !ingredient.ingredientId) {
        throw badRequest(`ingredients[${index}] requires name or ingredientId`);
      }
      ingredient.quantity = optionalString(entry.quantity, `ingredients[${index}].quantity`, 60);
      ingredient.unit = optionalString(entry.unit, `ingredients[${index}].unit`, 30);
      return ingredient;
    });
  }

  if (!partial && (!input.name || !input.categoryId || input.price === undefined || !input.foodType || !input.availableMealTypes)) {
    throw badRequest("name, categoryId, price, foodType and availableMealTypes are required");
  }
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export function parseFoodImageInput(body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const url = requiredString(body.url, "Image URL", 1000);
  if (!/^https?:\/\//i.test(url)) throw badRequest("Image URL must be a valid URL");
  return {
    url,
    storageKey: optionalString(body.storageKey, "storageKey", 500),
    altText: optionalString(body.altText, "altText", 200),
    isPrimary: body.isPrimary === true,
    sortOrder: body.sortOrder === undefined ? 0 : (optionalInt(body.sortOrder, "sortOrder", 0, 100000) ?? 0),
  };
}

export function parseFoodImageUpdateInput(body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: { altText?: string | null; isPrimary?: boolean; sortOrder?: number } = {};
  if (body.altText !== undefined) input.altText = optionalString(body.altText, "altText", 200);
  if (body.isPrimary !== undefined) {
    const value = optionalBool(body.isPrimary, "isPrimary");
    if (value !== undefined) input.isPrimary = value;
  }
  if (body.sortOrder !== undefined) input.sortOrder = optionalInt(body.sortOrder, "sortOrder", 0, 100000) ?? 0;
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export type DailyMenuInput = {
  date?: Date;
  breakfastAvailable?: boolean;
  lunchAvailable?: boolean;
  snackAvailable?: boolean;
  dinnerAvailable?: boolean;
};

export function parseDailyMenuInput(body: unknown, partial = false): DailyMenuInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: DailyMenuInput = {};
  if (body.date !== undefined) {
    const date = optionalDateOnly(body.date, "date");
    if (!date) throw badRequest("date is required (YYYY-MM-DD)");
    input.date = date;
  }
  for (const flag of ["breakfastAvailable", "lunchAvailable", "snackAvailable", "dinnerAvailable"] as const) {
    const value = optionalBool(body[flag], flag);
    if (value !== undefined) input[flag] = value;
  }
  if (!partial && !input.date) throw badRequest("date is required (YYYY-MM-DD)");
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export function parseMenuItemInput(body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const mealType = str(body.mealType).toUpperCase();
  if (!MEAL_TYPES.has(mealType)) throw badRequest("mealType must be one of: BREAKFAST, LUNCH, SNACK, DINNER");
  const foodItemId = str(body.foodItemId);
  if (!foodItemId) throw badRequest("foodItemId is required");
  return {
    mealType,
    foodItemId,
    sortOrder: body.sortOrder === undefined ? 0 : (optionalInt(body.sortOrder, "sortOrder", 0, 100000) ?? 0),
  };
}

export type WeeklyMenuInput = {
  name?: string;
  isActive?: boolean;
  effectiveFrom?: Date | null;
  effectiveTo?: Date | null;
};

export function parseWeeklyMenuInput(body: unknown, partial = false): WeeklyMenuInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: WeeklyMenuInput = {};
  if (body.name !== undefined) {
    const name = requiredString(body.name, "Name", 160);
    if (name.length < 2) throw badRequest("Name must be at least 2 characters");
    input.name = name;
  }
  if (body.isActive !== undefined) {
    const value = optionalBool(body.isActive, "isActive");
    if (value !== undefined) input.isActive = value;
  }
  if (body.effectiveFrom !== undefined) {
    input.effectiveFrom = body.effectiveFrom === null || body.effectiveFrom === "" ? null : optionalDateOnly(body.effectiveFrom, "effectiveFrom") ?? null;
  }
  if (body.effectiveTo !== undefined) {
    input.effectiveTo = body.effectiveTo === null || body.effectiveTo === "" ? null : optionalDateOnly(body.effectiveTo, "effectiveTo") ?? null;
  }
  if (!partial && !input.name) throw badRequest("name is required");
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  if (input.effectiveFrom && input.effectiveTo && input.effectiveFrom > input.effectiveTo) {
    throw badRequest("effectiveFrom must be on or before effectiveTo");
  }
  return input;
}

export function parseWeeklyMenuItemInput(body: unknown) {
  const base = parseMenuItemInput(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const dayOfWeek = str(body.dayOfWeek).toUpperCase();
  if (!DAYS_OF_WEEK.has(dayOfWeek)) throw badRequest("dayOfWeek must be a valid day");
  return { ...base, dayOfWeek };
}

export type PlanInput = {
  name?: string;
  slug?: string;
  description?: string | null;
  durationType?: string;
  durationDays?: number;
  mealsPerDay?: number;
  totalMeals?: number;
  mealTypes?: string[];
  serviceDays?: string[];
  fulfillmentModes?: string[];
  price?: number;
  currency?: string | null;
  includedServices?: string[];
  skipMealPolicy?: string | null;
  pausePolicy?: string | null;
  maxSkipsPerWeek?: number | null;
  maxPauseDays?: number | null;
  isPublished?: boolean;
  isActive?: boolean;
};

export function parsePlanInput(body: unknown, partial = false): PlanInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: PlanInput = {};

  if (body.name !== undefined) {
    const name = requiredString(body.name, "Name", 160);
    if (name.length < 2) throw badRequest("Name must be at least 2 characters");
    input.name = name;
  }
  if (body.description !== undefined) input.description = optionalString(body.description, "Description", 5000);
  if (body.durationType !== undefined) {
    const value = optionalEnum(body.durationType, "durationType", PLAN_DURATIONS);
    if (value === undefined) throw badRequest("durationType is required");
    input.durationType = value;
  }
  if (body.durationDays !== undefined) {
    input.durationDays = optionalInt(body.durationDays, "durationDays", 1, 366) ?? undefined;
    if (input.durationDays === undefined) throw badRequest("durationDays must be an integer between 1 and 366");
  }
  if (body.mealsPerDay !== undefined) {
    input.mealsPerDay = optionalInt(body.mealsPerDay, "mealsPerDay", 1, 4) ?? undefined;
    if (input.mealsPerDay === undefined) throw badRequest("mealsPerDay must be an integer between 1 and 4");
  }
  if (body.mealTypes !== undefined) {
    const value = optionalEnumArray(body.mealTypes, "mealTypes", MEAL_TYPES);
    if (!value || value.length === 0) throw badRequest("mealTypes must contain at least one meal type");
    input.mealTypes = value;
  }
  if (body.serviceDays !== undefined) {
    const value = optionalEnumArray(body.serviceDays, "serviceDays", DAYS_OF_WEEK);
    if (!value || value.length === 0) throw badRequest("serviceDays must contain at least one day");
    input.serviceDays = value;
  }
  if (body.fulfillmentModes !== undefined) {
    const value = optionalEnumArray(body.fulfillmentModes, "fulfillmentModes", FULFILLMENT_MODES);
    if (!value || value.length === 0) throw badRequest("fulfillmentModes must contain at least one mode");
    input.fulfillmentModes = value;
  }
  if (body.price !== undefined) {
    const price = requiredMoney(body.price, "price");
    if (price <= 0) throw badRequest("price must be greater than 0");
    input.price = price;
  }
  if (body.currency !== undefined) {
    const currency = optionalString(body.currency, "currency", 10);
    if (currency && !/^[A-Z]{3}$/.test(currency)) throw badRequest("currency must be a 3-letter code");
    input.currency = currency;
  }
  if (body.includedServices !== undefined) {
    if (!Array.isArray(body.includedServices)) throw badRequest("includedServices must be an array");
    if (body.includedServices.length > 50) throw badRequest("Too many included services");
    input.includedServices = body.includedServices.map((item, index) =>
      requiredString(item, `includedServices[${index}]`, 200)
    );
  }
  if (body.skipMealPolicy !== undefined) input.skipMealPolicy = optionalString(body.skipMealPolicy, "skipMealPolicy", 2000);
  if (body.pausePolicy !== undefined) input.pausePolicy = optionalString(body.pausePolicy, "pausePolicy", 2000);
  if (body.maxSkipsPerWeek !== undefined) input.maxSkipsPerWeek = optionalInt(body.maxSkipsPerWeek, "maxSkipsPerWeek", 0, 7);
  if (body.maxPauseDays !== undefined) input.maxPauseDays = optionalInt(body.maxPauseDays, "maxPauseDays", 0, 366);
  for (const flag of ["isPublished", "isActive"] as const) {
    const value = optionalBool(body[flag], flag);
    if (value !== undefined) input[flag] = value;
  }

  if (!partial) {
    const required: Array<keyof PlanInput> = [
      "name",
      "durationType",
      "durationDays",
      "mealsPerDay",
      "mealTypes",
      "serviceDays",
      "fulfillmentModes",
      "price",
    ];
    const missing = required.filter((key) => input[key] === undefined);
    if (missing.length > 0) throw badRequest(`Missing required fields: ${missing.join(", ")}`);
  }
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export function validatePlanConsistency(input: {
  durationType?: string;
  durationDays?: number;
  mealsPerDay?: number;
  mealTypes?: string[];
  serviceDays?: string[];
  fulfillmentModes?: string[];
}) {
  if (input.mealsPerDay !== undefined && input.mealTypes !== undefined && input.mealsPerDay !== input.mealTypes.length) {
    throw badRequest("mealsPerDay must equal the number of mealTypes");
  }
  if (input.durationType === "WEEKLY" && input.durationDays !== undefined && input.durationDays % 7 !== 0) {
    throw badRequest("WEEKLY plans must have a duration in whole weeks");
  }
  if (input.durationType === "MONTHLY" && input.durationDays !== undefined && (input.durationDays < 28 || input.durationDays > 31)) {
    throw badRequest("MONTHLY plans must have a duration between 28 and 31 days");
  }
  if (input.mealTypes && input.mealsPerDay === undefined && input.mealTypes.length > 4) {
    throw badRequest("A plan cannot have more than 4 meals per day");
  }
}

export function computeTotalMeals(input: {
  durationDays: number;
  mealsPerDay: number;
  serviceDays: string[];
}) {
  const weeks = Math.max(1, Math.ceil(input.durationDays / 7));
  return input.mealsPerDay * input.serviceDays.length * weeks;
}

export function parseDocumentInput(body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const type = str(body.type).toUpperCase();
  if (!DOCUMENT_TYPES.has(type)) {
    throw badRequest(`type must be one of: ${[...DOCUMENT_TYPES].join(", ")}`);
  }
  const fileUrl = requiredString(body.fileUrl, "fileUrl", 1000);
  if (!/^https?:\/\//i.test(fileUrl)) throw badRequest("fileUrl must be a valid URL");
  const storageKey = optionalString(body.storageKey, "storageKey", 500);
  const fileSize = body.fileSize === undefined ? null : optionalInt(body.fileSize, "fileSize", 0, 50 * 1024 * 1024);
  return {
    type,
    title: optionalString(body.title, "title", 200),
    fileUrl,
    storageKey,
    mimeType: optionalString(body.mimeType, "mimeType", 120),
    fileSize,
  };
}

export function parseDocumentUpdateInput(body: unknown) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: { title?: string | null; fileUrl?: string; storageKey?: string | null; mimeType?: string | null; fileSize?: number | null } = {};
  if (body.title !== undefined) input.title = optionalString(body.title, "title", 200);
  if (body.fileUrl !== undefined) {
    if (body.fileUrl === null) throw badRequest("fileUrl cannot be null");
    const fileUrl = requiredString(body.fileUrl, "fileUrl", 1000);
    if (!/^https?:\/\//i.test(fileUrl)) throw badRequest("fileUrl must be a valid URL");
    input.fileUrl = fileUrl;
  }
  if (body.storageKey !== undefined) input.storageKey = optionalString(body.storageKey, "storageKey", 500);
  if (body.mimeType !== undefined) input.mimeType = optionalString(body.mimeType, "mimeType", 120);
  if (body.fileSize !== undefined) input.fileSize = optionalInt(body.fileSize, "fileSize", 0, 50 * 1024 * 1024);
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}
