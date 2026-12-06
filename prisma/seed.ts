import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { LocationStatus, LocationType, PrismaClient } from "../generated/prisma/client";

const foodCategories = [
  {
    name: "Gujarati",
    slug: "gujarati",
    description: "Gujarati thalis, snacks and home-style meals",
    sortOrder: 1,
  },
  {
    name: "North Indian",
    slug: "north-indian",
    description: "Punjabi, Rajasthani and North Indian curries",
    sortOrder: 2,
  },
  {
    name: "South Indian",
    slug: "south-indian",
    description: "Dosa, idli, vada and South Indian meals",
    sortOrder: 3,
  },
  {
    name: "Jain",
    slug: "jain",
    description: "Jain-friendly meals without onion and garlic",
    sortOrder: 4,
  },
  {
    name: "Snacks",
    slug: "snacks",
    description: "Snacks, chaats and evening items",
    sortOrder: 5,
  },
  {
    name: "Healthy",
    slug: "healthy",
    description: "Low-oil, high-protein and diet-friendly meals",
    sortOrder: 6,
  },
  {
    name: "Biryani",
    slug: "biryani",
    description: "Veg and non-veg biryani options",
    sortOrder: 7,
  },
  {
    name: "Desserts",
    slug: "desserts",
    description: "Indian sweets and dessert add-ons",
    sortOrder: 8,
  },
] as const;

type SeedLocation = {
  type: LocationType;
  name: string;
  slug: string;
  pincode?: string;
  parentSlug?: string;
  sortOrder: number;
};

const locations: SeedLocation[] = [
  { type: LocationType.STATE, name: "Gujarat", slug: "gujarat", sortOrder: 1 },
  {
    type: LocationType.CITY,
    name: "Ahmedabad",
    slug: "ahmedabad",
    parentSlug: "gujarat",
    sortOrder: 1,
  },
  {
    type: LocationType.AREA,
    name: "Satellite",
    slug: "area-satellite",
    parentSlug: "ahmedabad",
    sortOrder: 1,
  },
  {
    type: LocationType.AREA,
    name: "Vastrapur",
    slug: "area-vastrapur",
    parentSlug: "ahmedabad",
    sortOrder: 2,
  },
  {
    type: LocationType.AREA,
    name: "Thaltej",
    slug: "area-thaltej",
    parentSlug: "ahmedabad",
    sortOrder: 3,
  },
  {
    type: LocationType.AREA,
    name: "Jodhpur",
    slug: "area-jodhpur",
    parentSlug: "ahmedabad",
    sortOrder: 4,
  },
  {
    type: LocationType.AREA,
    name: "Maninagar",
    slug: "area-maninagar",
    parentSlug: "ahmedabad",
    sortOrder: 5,
  },
  {
    type: LocationType.AREA,
    name: "Naranpura",
    slug: "area-naranpura",
    parentSlug: "ahmedabad",
    sortOrder: 6,
  },
  {
    type: LocationType.AREA,
    name: "Navrangpura",
    slug: "area-navrangpura",
    parentSlug: "ahmedabad",
    sortOrder: 7,
  },
  {
    type: LocationType.AREA,
    name: "Paldi",
    slug: "area-paldi",
    parentSlug: "ahmedabad",
    sortOrder: 8,
  },
  {
    type: LocationType.AREA,
    name: "CG Road",
    slug: "area-cg-road",
    parentSlug: "ahmedabad",
    sortOrder: 9,
  },
  {
    type: LocationType.AREA,
    name: "Ashram Road",
    slug: "area-ashram-road",
    parentSlug: "ahmedabad",
    sortOrder: 10,
  },
  {
    type: LocationType.PINCODE,
    name: "380015",
    slug: "pincode-380015",
    pincode: "380015",
    parentSlug: "area-satellite",
    sortOrder: 1,
  },
  {
    type: LocationType.PINCODE,
    name: "380052",
    slug: "pincode-380052",
    pincode: "380052",
    parentSlug: "area-thaltej",
    sortOrder: 1,
  },
  {
    type: LocationType.PINCODE,
    name: "380008",
    slug: "pincode-380008",
    pincode: "380008",
    parentSlug: "area-maninagar",
    sortOrder: 1,
  },
  {
    type: LocationType.PINCODE,
    name: "380013",
    slug: "pincode-380013",
    pincode: "380013",
    parentSlug: "area-naranpura",
    sortOrder: 1,
  },
  {
    type: LocationType.PINCODE,
    name: "380009",
    slug: "pincode-380009",
    pincode: "380009",
    parentSlug: "area-navrangpura",
    sortOrder: 1,
  },
  {
    type: LocationType.PINCODE,
    name: "380007",
    slug: "pincode-380007",
    pincode: "380007",
    parentSlug: "area-paldi",
    sortOrder: 1,
  },
  {
    type: LocationType.PINCODE,
    name: "380006",
    slug: "pincode-380006",
    pincode: "380006",
    parentSlug: "area-ashram-road",
    sortOrder: 1,
  },
];

const adminPermissions = [
  { key: "users.view", description: "View users" },
  { key: "users.manage", description: "Manage users" },
  { key: "providers.view", description: "View provider businesses" },
  { key: "providers.review", description: "Review provider verification" },
  { key: "providers.manage", description: "Manage provider businesses" },
  { key: "food.manage", description: "Manage food categories and items" },
  { key: "menus.manage", description: "Manage daily and weekly menus" },
  { key: "subscriptions.view", description: "View subscriptions" },
  { key: "subscriptions.manage", description: "Manage subscriptions" },
  { key: "orders.view", description: "View orders" },
  { key: "orders.manage", description: "Manage orders" },
  { key: "payments.view", description: "View payments" },
  { key: "payments.manage", description: "Manage payments" },
  { key: "refunds.manage", description: "Manage refunds" },
  { key: "commissions.view", description: "View commissions" },
  { key: "payouts.manage", description: "Manage provider payouts" },
  { key: "reviews.moderate", description: "Moderate reviews" },
  { key: "coupons.manage", description: "Manage coupons" },
  { key: "notifications.manage", description: "Manage notifications" },
  { key: "complaints.manage", description: "Manage complaints" },
  { key: "support.manage", description: "Manage support tickets" },
  { key: "content.manage", description: "Manage content sections" },
  { key: "settings.manage", description: "Manage platform settings" },
  { key: "admin.roles.manage", description: "Manage admin roles" },
  { key: "admin.permissions.manage", description: "Manage admin permissions" },
  { key: "reports.view", description: "View reports" },
  { key: "audit.view", description: "View admin activity logs" },
] as const;

const allPermissionKeys = adminPermissions.map((permission) => permission.key);

const adminRoles = [
  {
    name: "SUPER_ADMIN",
    description: "Full platform administrator",
    isSystem: true,
    permissions: allPermissionKeys,
  },
  {
    name: "OPERATIONS_ADMIN",
    description: "Manages providers, food, menus, orders and subscriptions",
    isSystem: true,
    permissions: [
      "providers.view",
      "providers.review",
      "providers.manage",
      "food.manage",
      "menus.manage",
      "subscriptions.view",
      "subscriptions.manage",
      "orders.view",
      "orders.manage",
      "reviews.moderate",
      "coupons.manage",
      "notifications.manage",
      "content.manage",
      "reports.view",
    ],
  },
  {
    name: "FINANCE_ADMIN",
    description: "Manages payments, refunds, commissions and payouts",
    isSystem: true,
    permissions: [
      "orders.view",
      "subscriptions.view",
      "payments.view",
      "payments.manage",
      "refunds.manage",
      "commissions.view",
      "payouts.manage",
      "reports.view",
      "audit.view",
    ],
  },
  {
    name: "SUPPORT_AGENT",
    description: "Handles customer and provider support requests",
    isSystem: true,
    permissions: [
      "users.view",
      "providers.view",
      "orders.view",
      "subscriptions.view",
      "payments.view",
      "reviews.moderate",
      "complaints.manage",
      "support.manage",
      "notifications.manage",
    ],
  },
] as const;

async function main() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      "DATABASE_URL environment variable is not set. Copy .env.example to .env and configure your PostgreSQL connection string."
    );
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    for (const category of foodCategories) {
      await prisma.foodCategory.upsert({
        where: { slug: category.slug },
        update: {
          name: category.name,
          description: category.description,
          isActive: true,
          sortOrder: category.sortOrder,
        },
        create: {
          name: category.name,
          slug: category.slug,
          description: category.description,
          isActive: true,
          sortOrder: category.sortOrder,
        },
      });
    }

    for (const location of locations) {
      const parent = location.parentSlug
        ? { connect: { slug: location.parentSlug } }
        : undefined;

      await prisma.location.upsert({
        where: { slug: location.slug },
        update: {
          type: location.type,
          name: location.name,
          pincode: location.pincode ?? null,
          status: LocationStatus.ACTIVE,
          sortOrder: location.sortOrder,
          ...(parent ? { parent } : {}),
        },
        create: {
          type: location.type,
          name: location.name,
          slug: location.slug,
          pincode: location.pincode ?? null,
          status: LocationStatus.ACTIVE,
          sortOrder: location.sortOrder,
          ...(parent ? { parent } : {}),
        },
      });
    }

    const permissionIds = new Map<string, string>();

    for (const permission of adminPermissions) {
      const record = await prisma.adminPermission.upsert({
        where: { key: permission.key },
        update: { description: permission.description },
        create: {
          key: permission.key,
          description: permission.description,
        },
      });
      permissionIds.set(permission.key, record.id);
    }

    for (const role of adminRoles) {
      const roleRecord = await prisma.adminRole.upsert({
        where: { name: role.name },
        update: {
          description: role.description,
          isSystem: role.isSystem,
        },
        create: {
          name: role.name,
          description: role.description,
          isSystem: role.isSystem,
        },
      });

      for (const permissionKey of role.permissions) {
        const permissionId = permissionIds.get(permissionKey);

        if (!permissionId) {
          throw new Error(`Missing admin permission seed record: ${permissionKey}`);
        }

        await prisma.adminRolePermission.upsert({
          where: {
            adminRoleId_adminPermissionId: {
              adminRoleId: roleRecord.id,
              adminPermissionId: permissionId,
            },
          },
          update: {
            adminRoleId: roleRecord.id,
            adminPermissionId: permissionId,
          },
          create: {
            adminRoleId: roleRecord.id,
            adminPermissionId: permissionId,
          },
        });
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
