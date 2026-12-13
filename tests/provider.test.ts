import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { UserRoleType } from "../generated/prisma/client";
import { hashPassword } from "../lib/auth/password";
import { AuthError } from "../lib/auth/errors";
import {
  getProviderProfile,
  getProviderAccount,
  updateProviderProfile,
} from "../lib/provider/profile";
import {
  listProviderBusinesses,
  getProviderBusiness,
  createProviderBusiness,
  updateProviderBusiness,
  setServiceAreas,
  setBusinessHours,
  getAvailability,
  updateAvailability,
  listUnavailableDates,
  addUnavailableDate,
  removeUnavailableDate,
} from "../lib/provider/business";
import {
  getVerification,
  submitVerification,
  listDocuments,
  createDocument,
  updateDocument,
  deleteDocument,
} from "../lib/provider/verification";
import {
  listProviderFoodCategories,
  setProviderFoodCategories,
  createFoodItem,
  getFoodItem,
  updateFoodItem,
  deleteFoodItem,
  addFoodImage,
  updateFoodImage,
  deleteFoodImage,
} from "../lib/provider/food";
import {
  createDailyMenu,
  getDailyMenu,
  updateDailyMenu,
  setDailyMenuPublished,
  deleteDailyMenu,
  addDailyMenuItem,
  removeDailyMenuItem,
  createWeeklyMenu,
  getWeeklyMenu,
  updateWeeklyMenu,
  deleteWeeklyMenu,
  addWeeklyMenuItem,
  removeWeeklyMenuItem,
} from "../lib/provider/menus";
import {
  listSubscriptionPlans,
  getSubscriptionPlan,
  createSubscriptionPlan,
  updateSubscriptionPlan,
  setSubscriptionPlanActive,
  deleteSubscriptionPlan,
} from "../lib/provider/plans";
import { getProviderDashboard } from "../lib/provider/dashboard";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const run = Date.now();

const userIds: string[] = [];
const profileIds: string[] = [];
const businessIds: string[] = [];
const categoryIds: string[] = [];
const locationIds: string[] = [];
let seq = 0;

function nextPhone() {
  seq += 1;
  return `7${String(seq).padStart(9, "0")}`;
}

async function createProvider(suffix: string) {
  const user = await prisma.user.create({
    data: {
      name: `Provider ${suffix}`,
      email: `prov-${suffix}-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("ProviderPass1"),
      roles: { create: { role: UserRoleType.PROVIDER } },
      providerProfile: { create: { displayName: `Provider ${suffix}` } },
    },
    select: { id: true, providerProfile: { select: { id: true } } },
  });
  userIds.push(user.id);
  profileIds.push(user.providerProfile!.id);
  return { userId: user.id, profileId: user.providerProfile!.id };
}

const validBusiness = {
  businessName: "Test Kitchen",
  businessType: "HOME_KITCHEN",
  addressLine1: "12 Test Lane",
  city: "Ahmedabad",
  state: "Gujarat",
  pincode: "380015",
  phone: "9876500001",
};

const validPlan = {
  name: "Weekly Veg Plan",
  durationType: "WEEKLY",
  durationDays: 7,
  mealsPerDay: 2,
  mealTypes: ["LUNCH", "DINNER"],
  serviceDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"],
  fulfillmentModes: ["DELIVERY"],
  price: 999,
};

describe("provider backend", () => {
  let providerA: { userId: string; profileId: string };
  let providerB: { userId: string; profileId: string };
  let businessId: string;
  let businessSlug: string;
  let categoryId: string;
  let itemId: string;

  before(async () => {
    assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for provider tests");
    providerA = await createProvider("a");
    providerB = await createProvider("b");

    const business = await createProviderBusiness(providerA.profileId, {
      ...validBusiness,
      businessName: `Test Kitchen ${run}`,
    });
    businessId = business.id;
    businessSlug = business.slug;
    businessIds.push(business.id);

    const businessB = await createProviderBusiness(providerB.profileId, {
      ...validBusiness,
      businessName: `Other Kitchen ${run}`,
    });
    businessIds.push(businessB.id);

    const category = await prisma.foodCategory.create({
      data: { name: `Provider Category ${run}`, slug: `provider-cat-${run}`, isActive: true },
      select: { id: true },
    });
    categoryIds.push(category.id);
    categoryId = category.id;

    const location = await prisma.location.create({
      data: { type: "PINCODE", name: `Test Area ${run}`, pincode: "380015", status: "ACTIVE" },
      select: { id: true },
    });
    locationIds.push(location.id);
  });

  after(async () => {
    await prisma.dailyMenuItem.deleteMany({ where: { dailyMenu: { providerBusinessId: { in: businessIds } } } });
    await prisma.dailyMenu.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.weeklyMenuItem.deleteMany({ where: { weeklyMenu: { providerBusinessId: { in: businessIds } } } });
    await prisma.weeklyMenu.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.subscriptionPlan.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.foodItemIngredient.deleteMany({ where: { foodItem: { providerBusinessId: { in: businessIds } } } });
    await prisma.foodImage.deleteMany({ where: { foodItem: { providerBusinessId: { in: businessIds } } } });
    await prisma.foodItem.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerFoodCategory.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerDocument.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerVerification.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerServiceArea.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.businessHours.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerAvailability.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerUnavailableDate.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.ingredient.deleteMany({ where: { name: { contains: `Ing ${run}` } } });
    await prisma.foodCategory.deleteMany({ where: { id: { in: categoryIds } } });
    await prisma.location.deleteMany({ where: { id: { in: locationIds } } });
    await prisma.providerBusiness.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("gets, updates, and returns the provider profile and account", async () => {
    const profile = await getProviderProfile(providerA.userId);
    assert.equal(profile.account.id, providerA.userId);
    assert.equal("passwordHash" in profile.account, false);
    assert.deepEqual(profile.account.roles, ["PROVIDER"]);
    assert.ok(profile.profile);

    const updated = await updateProviderProfile(providerA.userId, {
      displayName: "Asha Provider",
      phone: "9876500010",
      whatsapp: "9876500011",
      name: "Asha Kumar",
      status: "SUSPENDED",
      roles: ["ADMIN"],
    });
    assert.equal(updated.profile?.displayName, "Asha Provider");
    assert.equal(updated.profile?.phone, "9876500010");
    assert.equal(updated.account.name, "Asha Kumar");
    assert.equal(updated.account.status, "ACTIVE");

    const account = await getProviderAccount(providerA.userId);
    assert.equal(account.id, providerA.userId);
    assert.equal("passwordHash" in account, false);
    assert.equal(account.providerProfile?.displayName, "Asha Provider");

    await assert.rejects(() => updateProviderProfile(providerA.userId, { phone: "123" }), AuthError);
    await assert.rejects(() => updateProviderProfile(providerA.userId, {}), AuthError);
  });

  it("creates, lists, gets, and updates businesses with ownership checks", async () => {
    const list = await listProviderBusinesses(providerA.profileId);
    assert.ok(list.some((b) => b.id === businessId));
    assert.ok(!list.some((b) => b.businessName === `Other Kitchen ${run}`));

    const detail = await getProviderBusiness(providerA.profileId, businessSlug);
    assert.equal(detail.id, businessId);
    assert.equal(detail.status, "DRAFT");
    assert.equal(detail.isPublished, false);
    assert.equal("internalNotes" in (detail.verification ?? {}), false);

    const updated = await updateProviderBusiness(providerA.profileId, businessId, {
      tagline: "Home-style tiffin",
      description: "Fresh homemade meals",
      phone: "9876500020",
      deliveryMode: "DELIVERY",
      baseDeliveryFee: 25,
      minOrderAmount: 100,
      prepTimeMinutes: 20,
      status: "APPROVED",
      isPublished: true,
      ratingAverage: 5,
    });
    assert.equal(updated.tagline, "Home-style tiffin");
    assert.equal(updated.deliveryMode, "DELIVERY");
    // Admin-controlled fields cannot be changed by the provider.
    assert.equal(updated.status, "DRAFT");
    assert.equal(updated.isPublished, false);
    assert.equal(Number(updated.ratingAverage), 0);

    // Provider B cannot access provider A's business.
    await assert.rejects(() => getProviderBusiness(providerB.profileId, businessId), AuthError);
    await assert.rejects(() => updateProviderBusiness(providerB.profileId, businessId, { city: "X" }), AuthError);
    await assert.rejects(() => getProviderBusiness(providerB.profileId, businessSlug), AuthError);

    await assert.rejects(
      () => createProviderBusiness(providerA.profileId, { businessName: "X" }),
      AuthError
    );
    await assert.rejects(
      () => updateProviderBusiness(providerA.profileId, businessId, { pincode: "123" }),
      AuthError
    );
  });

  it("manages service areas, hours, availability, and unavailable dates", async () => {
    const areas = await setServiceAreas(providerA.profileId, businessId, {
      serviceAreas: [
        { locationId: locationIds[0], deliveryAvailable: true, deliveryFee: 20, minOrderAmount: 50 },
      ],
    });
    assert.equal(areas.length, 1);
    assert.equal(areas[0].location.pincode, "380015");

    await assert.rejects(
      () => setServiceAreas(providerA.profileId, businessId, { serviceAreas: [{ locationId: "nonexistent" }] }),
      AuthError
    );
    await assert.rejects(
      () => setServiceAreas(providerB.profileId, businessId, { serviceAreas: [] }),
      AuthError
    );

    const hours = await setBusinessHours(providerA.profileId, businessId, {
      hours: [
        { dayOfWeek: "MONDAY", isOpen: true, lunchStart: "12:00", lunchEnd: "15:00", dinnerStart: "19:00", dinnerEnd: "22:00" },
        { dayOfWeek: "SUNDAY", isOpen: false },
      ],
    });
    assert.equal(hours.length, 2);
    const monday = hours.find((h) => h.dayOfWeek === "MONDAY");
    assert.equal(monday?.lunchStart, "12:00");

    await assert.rejects(
      () => setBusinessHours(providerA.profileId, businessId, {
        hours: [{ dayOfWeek: "MONDAY", lunchStart: "18:00", lunchEnd: "12:00" }],
      }),
      AuthError
    );
    await assert.rejects(
      () => setBusinessHours(providerA.profileId, businessId, {
        hours: [{ dayOfWeek: "MONDAY", lunchStart: "12:00" }],
      }),
      AuthError
    );

    const availability = await updateAvailability(providerA.profileId, businessId, {
      ordersPaused: false,
      lunchAvailable: true,
      dinnerAvailable: true,
      breakfastAvailable: false,
      maxOrdersPerDay: 50,
    });
    assert.equal(availability.maxOrdersPerDay, 50);
    assert.equal(availability.breakfastAvailable, false);
    const fetchedAvailability = await getAvailability(providerA.profileId, businessId);
    assert.equal(fetchedAvailability?.isOpen, true);
    await assert.rejects(
      () => updateAvailability(providerB.profileId, businessId, { isOpen: false }),
      AuthError
    );

    const unavail = await addUnavailableDate(providerA.profileId, businessId, {
      date: "2026-12-25",
      mealType: "LUNCH",
      reason: "Holiday",
    });
    assert.equal(unavail.mealType, "LUNCH");
    const list = await listUnavailableDates(providerA.profileId, businessId);
    assert.equal(list.length, 1);
    await assert.rejects(
      () => removeUnavailableDate(providerB.profileId, businessId, unavail.id),
      AuthError
    );
    await removeUnavailableDate(providerA.profileId, businessId, unavail.id);
    assert.equal((await listUnavailableDates(providerA.profileId, businessId)).length, 0);
  });

  it("handles verification submission and documents without self-approval", async () => {
    const initial = await getVerification(providerA.profileId, businessId);
    assert.equal(initial.verification.status, "UNSUBMITTED");

    const doc = await createDocument(providerA.profileId, businessId, {
      type: "FSSAI",
      title: "FSSAI License",
      fileUrl: "https://example.com/fssai.pdf",
      mimeType: "application/pdf",
    });
    assert.equal(doc.status, "UPLOADED");
    assert.equal("reviewedById" in doc, false);

    const updatedDoc = await updateDocument(providerA.profileId, businessId, doc.id, {
      title: "FSSAI License 2026",
      status: "APPROVED",
      reviewedById: "admin",
    });
    assert.equal(updatedDoc.title, "FSSAI License 2026");
    assert.equal(updatedDoc.status, "UPLOADED");

    const submitted = await submitVerification(providerA.profileId, businessId);
    assert.equal(submitted.status, "PENDING");
    assert.ok(submitted.submittedAt);

    const afterSubmit = await getVerification(providerA.profileId, businessId);
    assert.equal(afterSubmit.verification.status, "PENDING");
    assert.equal(afterSubmit.documents[0].status, "UNDER_REVIEW");
    assert.equal("internalNotes" in afterSubmit.verification, false);

    // Cannot resubmit while pending; cannot edit docs under review.
    await assert.rejects(() => submitVerification(providerA.profileId, businessId), AuthError);
    await assert.rejects(
      () => updateDocument(providerA.profileId, businessId, doc.id, { title: "New" }),
      AuthError
    );
    await assert.rejects(
      () => deleteDocument(providerA.profileId, businessId, doc.id),
      AuthError
    );

    // Provider B cannot touch provider A's verification.
    await assert.rejects(() => getVerification(providerB.profileId, businessId), AuthError);
    await assert.rejects(
      () => createDocument(providerB.profileId, businessId, { type: "PAN", fileUrl: "https://x.com/a.pdf" }),
      AuthError
    );

    // Simulate admin rejection so docs become editable again, then delete.
    await prisma.providerDocument.update({ where: { id: doc.id }, data: { status: "REJECTED" } });
    await prisma.providerVerification.update({
      where: { providerBusinessId: businessId },
      data: { status: "REJECTED", rejectionReason: "Blurry" },
    });
    const resubmitted = await submitVerification(providerA.profileId, businessId);
    assert.equal(resubmitted.status, "PENDING");
    await prisma.providerVerification.update({
      where: { providerBusinessId: businessId },
      data: { status: "REJECTED" },
    });
    await prisma.providerDocument.update({ where: { id: doc.id }, data: { status: "REJECTED" } });
    await deleteDocument(providerA.profileId, businessId, doc.id);
    assert.equal((await listDocuments(providerA.profileId, businessId)).length, 0);

    // Once verified, documents are locked.
    await prisma.providerVerification.update({
      where: { providerBusinessId: businessId },
      data: { status: "VERIFIED" },
    });
    await assert.rejects(
      () => createDocument(providerA.profileId, businessId, { type: "PAN", fileUrl: "https://x.com/a.pdf" }),
      AuthError
    );
    await prisma.providerVerification.update({
      where: { providerBusinessId: businessId },
      data: { status: "UNSUBMITTED" },
    });
  });

  it("manages food categories and food items with ownership", async () => {
    const categories = await listProviderFoodCategories(providerA.profileId, businessId);
    assert.equal(categories.assigned.length, 0);

    const set = await setProviderFoodCategories(providerA.profileId, businessId, {
      foodCategoryIds: [categoryId],
    });
    assert.equal(set.assigned.length, 1);
    assert.equal(set.assigned[0].id, categoryId);

    await assert.rejects(
      () => setProviderFoodCategories(providerA.profileId, businessId, { foodCategoryIds: ["bad-id"] }),
      AuthError
    );

    // Cannot create an item in an unassigned category.
    const otherCategory = await prisma.foodCategory.create({
      data: { name: `Other Cat ${run}`, slug: `other-cat-${run}`, isActive: true },
      select: { id: true },
    });
    categoryIds.push(otherCategory.id);
    await assert.rejects(
      () =>
        createFoodItem(providerA.profileId, businessId, {
          name: "Bad Item",
          categoryId: otherCategory.id,
          price: 100,
          foodType: "VEG",
          availableMealTypes: ["LUNCH"],
        }),
      AuthError
    );

    const item = await createFoodItem(providerA.profileId, businessId, {
      name: `Paneer Tikka ${run}`,
      categoryId,
      price: 149.5,
      compareAtPrice: 199,
      foodType: "VEG",
      availableMealTypes: ["LUNCH", "DINNER"],
      description: "Grilled paneer",
      ingredients: [{ name: `Paneer ${run}`, quantity: "200", unit: "g" }, { name: `Spices ${run}` }],
    });
    itemId = item.id;
    assert.equal(item.isPublished, false);
    assert.equal(item.ingredients.length, 2);
    assert.equal(item.images.length, 0);

    const fetched = await getFoodItem(providerA.profileId, businessId, itemId);
    assert.equal(fetched.name, `Paneer Tikka ${run}`);

    const updated = await updateFoodItem(providerA.profileId, businessId, itemId, {
      price: 129,
      isPublished: true,
      isAvailable: true,
      ingredients: [{ name: `Paneer ${run}`, quantity: "250", unit: "g" }],
    });
    assert.equal(Number(updated.price), 129);
    assert.equal(updated.isPublished, true);
    assert.equal(updated.ingredients.length, 1);

    // Images: add two, set primary, delete one.
    const img1 = await addFoodImage(providerA.profileId, businessId, itemId, {
      url: "https://example.com/img1.jpg",
      isPrimary: true,
    });
    const img2 = await addFoodImage(providerA.profileId, businessId, itemId, {
      url: "https://example.com/img2.jpg",
    });
    const withImages = await getFoodItem(providerA.profileId, businessId, itemId);
    assert.equal(withImages.images.filter((i) => i.isPrimary).length, 1);

    const img2Primary = await updateFoodImage(providerA.profileId, businessId, itemId, img2.id, { isPrimary: true });
    assert.equal(img2Primary.isPrimary, true);
    const afterPrimary = await getFoodItem(providerA.profileId, businessId, itemId);
    assert.equal(afterPrimary.images.find((i) => i.isPrimary)?.id, img2.id);

    await deleteFoodImage(providerA.profileId, businessId, itemId, img1.id);

    // Ownership: provider B cannot see or mutate provider A's items.
    await assert.rejects(() => getFoodItem(providerB.profileId, businessId, itemId), AuthError);
    await assert.rejects(
      () => updateFoodItem(providerB.profileId, businessId, itemId, { price: 1 }),
      AuthError
    );
    await assert.rejects(() => deleteFoodItem(providerB.profileId, businessId, itemId), AuthError);
    await assert.rejects(
      () => addFoodImage(providerB.profileId, businessId, itemId, { url: "https://x.com/i.jpg" }),
      AuthError
    );

    // Validation failures.
    await assert.rejects(
      () => createFoodItem(providerA.profileId, businessId, { name: "X", categoryId, price: -5, foodType: "VEG", availableMealTypes: ["LUNCH"] }),
      AuthError
    );
    await assert.rejects(
      () => createFoodItem(providerA.profileId, businessId, { name: "X", categoryId, price: 10, foodType: "VEG", availableMealTypes: [] }),
      AuthError
    );

    await deleteFoodItem(providerA.profileId, businessId, itemId);
    await assert.rejects(() => getFoodItem(providerA.profileId, businessId, itemId), AuthError);
  });

  it("manages daily menus with publishing rules", async () => {
    // Need a published, available item for menu tests — recreate one.
    const item = await createFoodItem(providerA.profileId, businessId, {
      name: `Menu Item ${run}`,
      categoryId,
      price: 99,
      foodType: "VEG",
      availableMealTypes: ["LUNCH", "DINNER"],
      isPublished: true,
      isAvailable: true,
    });

    const date = "2026-12-20";
    const menu = await createDailyMenu(providerA.profileId, businessId, { date });
    assert.equal(menu.isPublished, false);
    assert.equal(menu.items.length, 0);

    await assert.rejects(() => createDailyMenu(providerA.profileId, businessId, { date }), AuthError);

    // Cannot publish an empty menu.
    await assert.rejects(() => setDailyMenuPublished(providerA.profileId, businessId, date, true), AuthError);

    const added = await addDailyMenuItem(providerA.profileId, businessId, date, {
      mealType: "LUNCH",
      foodItemId: item.id,
      sortOrder: 1,
    });
    assert.equal(added.mealType, "LUNCH");

    // Duplicate entry rejected.
    await assert.rejects(
      () => addDailyMenuItem(providerA.profileId, businessId, date, { mealType: "LUNCH", foodItemId: item.id }),
      AuthError
    );

    // Breakfast is disabled? Default flags are all true, so add a dinner item too.
    const dinnerItem = await addDailyMenuItem(providerA.profileId, businessId, date, {
      mealType: "DINNER",
      foodItemId: item.id,
    });
    assert.equal(dinnerItem.mealType, "DINNER");

    // Disable lunch availability, then lunch items should be rejected for new adds.
    await updateDailyMenu(providerA.profileId, businessId, date, { lunchAvailable: false });
    const item2 = await createFoodItem(providerA.profileId, businessId, {
      name: `Menu Item 2 ${run}`,
      categoryId,
      price: 89,
      foodType: "VEG",
      availableMealTypes: ["LUNCH"],
      isPublished: true,
      isAvailable: true,
    });
    await assert.rejects(
      () => addDailyMenuItem(providerA.profileId, businessId, date, { mealType: "LUNCH", foodItemId: item2.id }),
      AuthError
    );
    await updateDailyMenu(providerA.profileId, businessId, date, { lunchAvailable: true });

    // Food item from another business cannot be added.
    const otherItem = await prisma.foodItem.create({
      data: {
        providerBusinessId: (await prisma.providerBusiness.findFirstOrThrow({
          where: { providerProfileId: providerB.profileId },
          select: { id: true },
        })).id,
        categoryId,
        name: `Foreign Item ${run}`,
        slug: `foreign-${run}`,
        price: 50,
        foodType: "VEG",
        availableMealTypes: ["LUNCH"],
      },
      select: { id: true },
    });
    await assert.rejects(
      () => addDailyMenuItem(providerA.profileId, businessId, date, { mealType: "LUNCH", foodItemId: otherItem.id }),
      AuthError
    );

    const published = await setDailyMenuPublished(providerA.profileId, businessId, date, true);
    assert.equal(published.isPublished, true);
    assert.ok(published.publishedAt);
    assert.equal(published.items.length, 2);

    const fetched = await getDailyMenu(providerA.profileId, businessSlug, date);
    assert.equal(fetched.id, menu.id);

    const unpublished = await setDailyMenuPublished(providerA.profileId, businessId, date, false);
    assert.equal(unpublished.isPublished, false);

    // Ownership checks.
    await assert.rejects(() => getDailyMenu(providerB.profileId, businessId, date), AuthError);
    await assert.rejects(
      () => addDailyMenuItem(providerB.profileId, businessId, date, { mealType: "LUNCH", foodItemId: item.id }),
      AuthError
    );
    await assert.rejects(() => deleteDailyMenu(providerB.profileId, businessId, date), AuthError);

    // Remove item then delete menu.
    const withItems = await getDailyMenu(providerA.profileId, businessId, date);
    const lunchEntry = withItems.items.find((i) => i.mealType === "LUNCH");
    await removeDailyMenuItem(providerA.profileId, businessId, date, lunchEntry!.id);
    const afterRemove = await getDailyMenu(providerA.profileId, businessId, date);
    assert.equal(afterRemove.items.length, 1);
    await deleteDailyMenu(providerA.profileId, businessId, date);
    await assert.rejects(() => getDailyMenu(providerA.profileId, businessId, date), AuthError);

    await prisma.foodItem.deleteMany({ where: { id: { in: [item.id, item2.id, otherItem.id] } } });
  });

  it("manages weekly menus and validity dates", async () => {
    const item = await createFoodItem(providerA.profileId, businessId, {
      name: `Weekly Item ${run}`,
      categoryId,
      price: 79,
      foodType: "VEG",
      availableMealTypes: ["BREAKFAST", "LUNCH"],
      isPublished: true,
      isAvailable: true,
    });

    const menu = await createWeeklyMenu(providerA.profileId, businessId, {
      name: "Regular Week",
      effectiveFrom: "2026-12-01",
      effectiveTo: "2026-12-31",
    });
    assert.equal(menu.isActive, true);

    await assert.rejects(
      () => createWeeklyMenu(providerA.profileId, businessId, { name: "Bad", effectiveFrom: "2026-12-31", effectiveTo: "2026-12-01" }),
      AuthError
    );

    const added = await addWeeklyMenuItem(providerA.profileId, businessId, menu.id, {
      dayOfWeek: "MONDAY",
      mealType: "LUNCH",
      foodItemId: item.id,
    });
    assert.equal(added.dayOfWeek, "MONDAY");

    await assert.rejects(
      () => addWeeklyMenuItem(providerA.profileId, businessId, menu.id, {
        dayOfWeek: "MONDAY",
        mealType: "LUNCH",
        foodItemId: item.id,
      }),
      AuthError
    );
    await assert.rejects(
      () => addWeeklyMenuItem(providerA.profileId, businessId, menu.id, {
        dayOfWeek: "FUNDAY",
        mealType: "LUNCH",
        foodItemId: item.id,
      }),
      AuthError
    );

    // Deactivate = unpublish; reactivate.
    const inactive = await updateWeeklyMenu(providerA.profileId, businessId, menu.id, { isActive: false });
    assert.equal(inactive.isActive, false);
    const active = await updateWeeklyMenu(providerA.profileId, businessId, menu.id, { isActive: true, name: "Regular Week v2" });
    assert.equal(active.isActive, true);
    assert.equal(active.name, "Regular Week v2");

    // Partial date update still validated against stored bound.
    await assert.rejects(
      () => updateWeeklyMenu(providerA.profileId, businessId, menu.id, { effectiveFrom: "2027-01-01" }),
      AuthError
    );

    const fetched = await getWeeklyMenu(providerA.profileId, businessSlug, menu.id);
    assert.equal(fetched.id, menu.id);
    assert.equal(fetched.items.length, 1);

    await assert.rejects(() => getWeeklyMenu(providerB.profileId, businessId, menu.id), AuthError);
    await assert.rejects(
      () => addWeeklyMenuItem(providerB.profileId, businessId, menu.id, {
        dayOfWeek: "TUESDAY",
        mealType: "LUNCH",
        foodItemId: item.id,
      }),
      AuthError
    );

    await removeWeeklyMenuItem(providerA.profileId, businessId, menu.id, added.id);
    await deleteWeeklyMenu(providerA.profileId, businessId, menu.id);
    await assert.rejects(() => getWeeklyMenu(providerA.profileId, businessId, menu.id), AuthError);

    await prisma.foodItem.delete({ where: { id: item.id } });
  });

  it("manages subscription plans with validation", async () => {
    const plan = await createSubscriptionPlan(providerA.profileId, businessId, validPlan);
    assert.equal(plan.totalMeals, 2 * 5 * 1);
    assert.equal(plan.isActive, true);
    assert.equal(plan.isPublished, false);
    assert.equal(plan.currency, "INR");

    const fetched = await getSubscriptionPlan(providerA.profileId, businessSlug, plan.id);
    assert.equal(fetched.name, "Weekly Veg Plan");

    const list = await listSubscriptionPlans(providerA.profileId, businessId);
    assert.equal(list.length, 1);

    // Invalid configurations.
    await assert.rejects(
      () => createSubscriptionPlan(providerA.profileId, businessId, { ...validPlan, price: 0 }),
      AuthError
    );
    await assert.rejects(
      () => createSubscriptionPlan(providerA.profileId, businessId, { ...validPlan, price: -10 }),
      AuthError
    );
    await assert.rejects(
      () => createSubscriptionPlan(providerA.profileId, businessId, { ...validPlan, durationDays: 8 }),
      AuthError
    );
    await assert.rejects(
      () =>
        createSubscriptionPlan(providerA.profileId, businessId, {
          ...validPlan,
          durationType: "MONTHLY",
          durationDays: 10,
        }),
      AuthError
    );
    await assert.rejects(
      () =>
        createSubscriptionPlan(providerA.profileId, businessId, {
          ...validPlan,
          mealsPerDay: 3, // mealTypes still has 2 entries
        }),
      AuthError
    );
    await assert.rejects(
      () => createSubscriptionPlan(providerA.profileId, businessId, { ...validPlan, serviceDays: [] }),
      AuthError
    );
    await assert.rejects(
      () => createSubscriptionPlan(providerA.profileId, businessId, { ...validPlan, fulfillmentModes: [] }),
      AuthError
    );

    // Update: change price and publish; totalMeals recompute on duration change.
    const updated = await updateSubscriptionPlan(providerA.profileId, businessId, plan.id, {
      price: 1199,
      isPublished: true,
      durationDays: 14,
    });
    assert.equal(Number(updated.price), 1199);
    assert.equal(updated.isPublished, true);
    assert.equal(updated.totalMeals, 2 * 5 * 2);

    // Activate/deactivate.
    const deactivated = await setSubscriptionPlanActive(providerA.profileId, businessId, plan.id, false);
    assert.equal(deactivated.isActive, false);
    const reactivated = await setSubscriptionPlanActive(providerA.profileId, businessId, plan.id, true);
    assert.equal(reactivated.isActive, true);

    // Ownership.
    await assert.rejects(() => getSubscriptionPlan(providerB.profileId, businessId, plan.id), AuthError);
    await assert.rejects(
      () => updateSubscriptionPlan(providerB.profileId, businessId, plan.id, { price: 1 }),
      AuthError
    );
    await assert.rejects(
      () => setSubscriptionPlanActive(providerB.profileId, businessId, plan.id, false),
      AuthError
    );
    await assert.rejects(() => deleteSubscriptionPlan(providerB.profileId, businessId, plan.id), AuthError);

    // Partial update consistency: reducing mealTypes must keep mealsPerDay in sync.
    await assert.rejects(
      () => updateSubscriptionPlan(providerA.profileId, businessId, plan.id, { mealTypes: ["LUNCH"] }),
      AuthError
    );

    await deleteSubscriptionPlan(providerA.profileId, businessId, plan.id);
    await assert.rejects(() => getSubscriptionPlan(providerA.profileId, businessId, plan.id), AuthError);
  });

  it("returns a dashboard summary", async () => {
    const dashboard = await getProviderDashboard(providerA.profileId);
    assert.equal(dashboard.businesses.length, 1);
    const summary = dashboard.businesses[0];
    assert.equal(summary.business.id, businessId);
    assert.equal(typeof summary.foodItemCount, "number");
    assert.equal(typeof summary.publishedMenuCount, "number");
    assert.equal(typeof summary.activeSubscriptionPlanCount, "number");
    assert.equal(summary.verification.status, "UNSUBMITTED");
    assert.equal(typeof summary.profileCompletion.completed, "boolean");
    assert.ok(Array.isArray(summary.profileCompletion.missing));
    assert.equal(dashboard.totals.businesses, 1);
  });
});
