import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import {
  UserRoleType,
  ProviderStatus,
  FoodType,
  MealType,
  DeliveryMode,
} from "../generated/prisma/client";
import { hashPassword } from "../lib/auth/password";
import {
  getCustomerProfile,
  getCustomerAccount,
  updateCustomerProfile,
} from "../lib/customer/profile";
import {
  listAddresses,
  getAddress,
  createAddress,
  updateAddress,
  deleteAddress,
  setDefaultAddress,
} from "../lib/customer/addresses";
import {
  listProviders,
  getProvider,
} from "../lib/discovery/providers";
import {
  listFoodCategories,
  getFoodCategory,
  listFoodItems,
  getFoodItem,
  getProviderMenu,
} from "../lib/discovery/food";
import {
  listFavoriteProviders,
  addFavoriteProvider,
  removeFavoriteProvider,
  isFavoriteProvider,
  listFavoriteFoodItems,
  addFavoriteFoodItem,
  removeFavoriteFoodItem,
  isFavoriteFoodItem,
} from "../lib/customer/favorites";
import { AuthError } from "../lib/auth/errors";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const run = Date.now();

const customerIds: string[] = [];
const providerUserIds: string[] = [];
const businessIds: string[] = [];
const categoryIds: string[] = [];
const foodItemIds: string[] = [];

let seq = 0;
function nextPhone() {
  seq += 1;
  return `9${String(seq).padStart(9, "0")}`;
}

async function createCustomer(suffix: string) {
  const user = await prisma.user.create({
    data: {
      name: `Customer ${suffix}`,
      email: `cust-${suffix}-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("CustomerPass1"),
      roles: { create: { role: UserRoleType.CUSTOMER } },
      customerProfile: { create: { displayName: `Customer ${suffix}` } },
    },
    select: { id: true },
  });
  customerIds.push(user.id);
  return user.id;
}

async function createProviderBusiness(opts: {
  name: string;
  status?: ProviderStatus;
  isPublished?: boolean;
  city?: string;
  pincode?: string;
}) {
  const user = await prisma.user.create({
    data: {
      name: opts.name,
      email: `prov-${opts.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("ProviderPass1"),
      roles: { create: { role: UserRoleType.PROVIDER } },
      providerProfile: { create: { displayName: opts.name } },
    },
    select: { id: true, providerProfile: { select: { id: true } } },
  });
  providerUserIds.push(user.id);

  const business = await prisma.providerBusiness.create({
    data: {
      providerProfileId: user.providerProfile!.id,
      slug: `${opts.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${run}-${seq}`,
      businessName: opts.name,
      businessType: "HOME_KITCHEN",
      status: opts.status ?? ProviderStatus.APPROVED,
      isPublished: opts.isPublished ?? true,
      publishedAt: new Date(),
      city: opts.city ?? "Ahmedabad",
      state: "Gujarat",
      pincode: opts.pincode ?? "380015",
      country: "India",
      deliveryMode: DeliveryMode.BOTH,
      ratingAverage: 4.5,
      totalReviews: 10,
    },
    select: { id: true },
  });
  businessIds.push(business.id);
  return business.id;
}

async function createFoodItem(providerBusinessId: string, categoryId: string, slug: string, overrides: Record<string, unknown> = {}) {
  const item = await prisma.foodItem.create({
    data: {
      providerBusinessId,
      categoryId,
      name: `Item ${slug}`,
      slug,
      price: 100,
      foodType: FoodType.VEG,
      availableMealTypes: [MealType.LUNCH],
      isPublished: true,
      isAvailable: true,
      ...overrides,
    },
    select: { id: true },
  });
  foodItemIds.push(item.id);
  return item.id;
}

const validAddress = {
  label: "Home",
  line1: "123 Test Street",
  city: "Ahmedabad",
  state: "Gujarat",
  pincode: "380015",
  phone: "9876543210",
};

describe("customer backend", () => {
  let customerA: string;
  let customerB: string;
  let businessId: string;
  let hiddenBusinessId: string;
  let categoryId: string;
  let itemId: string;
  let draftItemId: string;

  before(async () => {
    assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for customer tests");
    customerA = await createCustomer("a");
    customerB = await createCustomer("b");
    businessId = await createProviderBusiness({ name: `Tiffin Corner ${run}`, city: "Ahmedabad" });
    hiddenBusinessId = await createProviderBusiness({
      name: `Hidden Kitchen ${run}`,
      status: ProviderStatus.PENDING,
      isPublished: false,
    });

    const category = await prisma.foodCategory.create({
      data: {
        name: `Test Category ${run}`,
        slug: `test-category-${run}`,
        isActive: true,
      },
      select: { id: true },
    });
    categoryIds.push(category.id);
    categoryId = category.id;

    await prisma.providerFoodCategory.create({
      data: { providerBusinessId: businessId, foodCategoryId: categoryId },
    });

    itemId = await createFoodItem(businessId, categoryId, `item-${run}-a`);
    draftItemId = await createFoodItem(businessId, categoryId, `item-${run}-draft`, {
      isPublished: false,
    });
    await createFoodItem(hiddenBusinessId, categoryId, `item-${run}-hidden`);
  });

  after(async () => {
    await prisma.providerFavorite.deleteMany({ where: { userId: { in: customerIds } } });
    await prisma.foodItemFavorite.deleteMany({ where: { userId: { in: customerIds } } });
    await prisma.dailyMenuItem.deleteMany({ where: { dailyMenu: { providerBusinessId: { in: businessIds } } } });
    await prisma.dailyMenu.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.weeklyMenuItem.deleteMany({ where: { weeklyMenu: { providerBusinessId: { in: businessIds } } } });
    await prisma.weeklyMenu.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.foodItem.deleteMany({ where: { id: { in: foodItemIds } } });
    await prisma.providerFoodCategory.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.foodCategory.deleteMany({ where: { id: { in: categoryIds } } });
    await prisma.providerBusiness.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.address.deleteMany({ where: { userId: { in: customerIds } } });
    await prisma.customerProfile.updateMany({ where: { userId: { in: customerIds } }, data: { defaultAddressId: null } });
    await prisma.session.deleteMany({ where: { userId: { in: [...customerIds, ...providerUserIds] } } });
    await prisma.user.deleteMany({ where: { id: { in: [...customerIds, ...providerUserIds] } } });
    await prisma.$disconnect();
  });

  it("gets and updates the customer profile without exposing secrets", async () => {
    const before = await getCustomerProfile(customerA);
    assert.equal(before.account.id, customerA);
    assert.equal("passwordHash" in before.account, false);
    assert.equal("roles" in before.account, true);

    const updated = await updateCustomerProfile(customerA, {
      name: "Updated Name",
      displayName: "Updated Display",
      dateOfBirth: "1990-05-10",
      dietaryPreferences: ["veg", "jain"],
      roles: ["ADMIN"],
      status: "SUSPENDED",
      passwordHash: "hacked",
    });
    assert.equal(updated.account.name, "Updated Name");
    assert.equal(updated.profile?.displayName, "Updated Display");
    assert.deepEqual(updated.account.roles, ["CUSTOMER"]);
    assert.equal(updated.account.status, "ACTIVE");
    assert.equal("passwordHash" in updated.account, false);
  });

  it("returns account info without credentials", async () => {
    const account = await getCustomerAccount(customerA);
    assert.equal(account.id, customerA);
    assert.equal("passwordHash" in account, false);
    assert.ok(account.customerProfile);
  });

  it("performs address CRUD with ownership enforcement", async () => {
    const created = await createAddress(customerA, validAddress);
    assert.equal(created.isDefault, false);
    assert.equal(created.pincode, "380015");

    const list = await listAddresses(customerA);
    assert.equal(list.length, 1);

    const fetched = await getAddress(customerA, created.id);
    assert.equal(fetched.id, created.id);

    const updated = await updateAddress(customerA, created.id, { city: "Surat", isDefault: true });
    assert.equal(updated.city, "Surat");
    assert.equal(updated.isDefault, true);

    const profile = await getCustomerProfile(customerA);
    assert.equal(profile.profile?.defaultAddressId, created.id);

    // Another customer cannot read, update, or delete it.
    await assert.rejects(() => getAddress(customerB, created.id), AuthError);
    await assert.rejects(() => updateAddress(customerB, created.id, { city: "X" }), AuthError);
    await assert.rejects(() => deleteAddress(customerB, created.id), AuthError);
    await assert.rejects(() => setDefaultAddress(customerB, created.id), AuthError);

    await deleteAddress(customerA, created.id);
    assert.equal((await listAddresses(customerA)).length, 0);
    const afterDelete = await getCustomerProfile(customerA);
    assert.equal(afterDelete.profile?.defaultAddressId, null);
  });

  it("enforces a single default address per customer", async () => {
    const a1 = await createAddress(customerA, { ...validAddress, line1: "Addr 1" });
    const a2 = await createAddress(customerA, { ...validAddress, line1: "Addr 2" });
    await setDefaultAddress(customerA, a1.id);
    await setDefaultAddress(customerA, a2.id);

    const addresses = await listAddresses(customerA);
    const defaults = addresses.filter((a) => a.isDefault);
    assert.equal(defaults.length, 1);
    assert.equal(defaults[0].id, a2.id);

    const profile = await getCustomerProfile(customerA);
    assert.equal(profile.profile?.defaultAddressId, a2.id);

    await deleteAddress(customerA, a1.id);
    await deleteAddress(customerA, a2.id);
  });

  it("validates required address fields", async () => {
    await assert.rejects(() => createAddress(customerA, { city: "X" }), AuthError);
    await assert.rejects(
      () => createAddress(customerA, { ...validAddress, pincode: "123" }),
      AuthError
    );
    await assert.rejects(
      () => createAddress(customerA, { ...validAddress, phone: "123" }),
      AuthError
    );
  });

  it("lists only approved, published providers publicly", async () => {
    const result = await listProviders({});
    const ids = result.data.map((p) => p.id);
    assert.ok(ids.includes(businessId));
    assert.ok(!ids.includes(hiddenBusinessId));
    assert.equal(result.pagination.total >= 1, true);

    const provider = await getProvider(businessId);
    assert.equal(provider.id, businessId);
    assert.equal("verification" in provider, false);
    assert.equal("documents" in provider, false);
    assert.equal("payoutAccounts" in provider, false);

    await assert.rejects(() => getProvider(hiddenBusinessId), AuthError);
  });

  it("filters and searches providers", async () => {
    const byName = await listProviders({ search: `Tiffin Corner ${run}` });
    assert.ok(byName.data.some((p) => p.id === businessId));

    const byCategory = await listProviders({ category: `test-category-${run}` });
    assert.ok(byCategory.data.some((p) => p.id === businessId));

    const byCity = await listProviders({ city: "Ahmedabad", pincode: "380015" });
    assert.ok(byCity.data.some((p) => p.id === businessId));

    const sorted = await listProviders({ sort: "name" });
    assert.ok(sorted.data.length >= 1);
  });

  it("lists categories and only published items from eligible providers", async () => {
    const categories = await listFoodCategories();
    assert.ok(categories.some((c) => c.id === categoryId));
    const category = await getFoodCategory(`test-category-${run}`);
    assert.equal(category.id, categoryId);

    const items = await listFoodItems({ category: `test-category-${run}` });
    const itemIdsResult = items.data.map((i) => i.id);
    assert.ok(itemIdsResult.includes(itemId));
    assert.ok(!itemIdsResult.includes(draftItemId));

    const byProvider = await listFoodItems({ providerBusinessId: businessId });
    assert.ok(byProvider.data.every((i) => i.providerBusiness.id === businessId));

    const detail = await getFoodItem(itemId);
    assert.equal(detail.id, itemId);
    await assert.rejects(() => getFoodItem(draftItemId), AuthError);
  });

  it("returns a provider's published menu with only public items", async () => {
    const menuDate = new Date("2026-12-01T00:00:00.000Z");
    await prisma.dailyMenu.create({
      data: {
        providerBusinessId: businessId,
        date: menuDate,
        isPublished: true,
        publishedAt: new Date(),
        items: {
          create: [
            { mealType: MealType.LUNCH, foodItemId: itemId, sortOrder: 1 },
            { mealType: MealType.LUNCH, foodItemId: draftItemId, sortOrder: 2 },
          ],
        },
      },
    });

    const menu = await getProviderMenu(businessId, "2026-12-01");
    assert.ok(menu.daily);
    assert.equal(menu.daily!.items.length, 1);
    assert.equal(menu.daily!.items[0].foodItem.id, itemId);

    await assert.rejects(() => getProviderMenu(hiddenBusinessId, "2026-12-01"), AuthError);
    await assert.rejects(() => getProviderMenu(businessId, "not-a-date"), AuthError);
  });

  it("manages provider and food favorites idempotently per customer", async () => {
    const fav1 = await addFavoriteProvider(customerA, businessId);
    assert.equal(fav1.providerBusiness.id, businessId);

    // Duplicate add is safe.
    await addFavoriteProvider(customerA, businessId);
    const providerFavs = await listFavoriteProviders(customerA);
    assert.equal(providerFavs.filter((f) => f.providerBusiness.id === businessId).length, 1);

    assert.equal((await isFavoriteProvider(customerA, businessId)).favorited, true);
    assert.equal((await isFavoriteProvider(customerB, businessId)).favorited, false);

    const itemFav = await addFavoriteFoodItem(customerA, itemId);
    assert.equal(itemFav.foodItem.id, itemId);
    await addFavoriteFoodItem(customerA, itemId);
    const itemFavs = await listFavoriteFoodItems(customerA);
    assert.equal(itemFavs.filter((f) => f.foodItem.id === itemId).length, 1);
    assert.equal((await isFavoriteFoodItem(customerA, itemId)).favorited, true);
    assert.equal((await isFavoriteFoodItem(customerB, itemId)).favorited, false);

    // Customers cannot remove each other's favorites.
    const crossRemove = await removeFavoriteProvider(customerB, businessId);
    assert.equal(crossRemove.removed, false);
    assert.equal((await isFavoriteProvider(customerA, businessId)).favorited, true);

    const removedProvider = await removeFavoriteProvider(customerA, businessId);
    assert.equal(removedProvider.removed, true);
    assert.equal((await isFavoriteProvider(customerA, businessId)).favorited, false);
    // Repeated remove is safe.
    assert.equal((await removeFavoriteProvider(customerA, businessId)).removed, false);

    assert.equal((await removeFavoriteFoodItem(customerA, itemId)).removed, true);
    assert.equal((await isFavoriteFoodItem(customerA, itemId)).favorited, false);
  });
});
