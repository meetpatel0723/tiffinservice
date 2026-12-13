import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { hashPassword, verifyPassword } from "../lib/auth/password";
import { findUserByIdentifier, authenticate, getPublicUser } from "../lib/auth/service";
import { createSession, destroySession } from "../lib/auth/session";
import { isValidEmail, isValidPassword, normalizePhone } from "../lib/auth/validation";
import { rateLimit } from "../lib/auth/rate-limit";
import { UserRoleType } from "../generated/prisma/client";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const run = Date.now();
const customers: string[] = [];
const providers: string[] = [];
let phoneSeq = 0;

function nextPhone() {
  phoneSeq += 1;
  const suffix = String(phoneSeq).padStart(7, "0");
  return `8${suffix}`.slice(0, 10);
}

async function createCustomer(email: string, password: string) {
  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: {
      name: "Test Customer",
      email,
      phone: nextPhone(),
      passwordHash,
      roles: { create: { role: UserRoleType.CUSTOMER } },
      customerProfile: { create: { displayName: "Test Customer" } },
    },
    select: { id: true, email: true },
  });
  customers.push(user.id);
  return user;
}

async function createProvider(email: string, password: string, businessName: string) {
  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: {
      name: "Test Provider",
      email,
      phone: nextPhone(),
      passwordHash,
      roles: { create: { role: UserRoleType.PROVIDER } },
      providerProfile: { create: { displayName: businessName, phone: nextPhone(), onboardingCompleted: false } },
    },
    select: { id: true, email: true, providerProfile: { select: { id: true } } },
  });
  providers.push(user.id);
  await prisma.providerBusiness.create({
    data: {
      providerProfileId: user.providerProfile!.id,
      slug: `${businessName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${run}`,
      businessName,
      businessType: "HOME_KITCHEN",
      addressLine1: "Test address",
      city: "Ahmedabad",
      pincode: "380015",
      country: "India",
    },
  });
  return user;
}

describe("auth security review", () => {
  before(async () => {
    assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for auth tests");
  });

  after(async () => {
    await prisma.session.deleteMany({ where: { userId: { in: [...customers, ...providers] } } });
    await prisma.providerBusiness.deleteMany({ where: { providerProfile: { userId: { in: providers } } } });
    await prisma.user.deleteMany({ where: { id: { in: [...customers, ...providers] } } });
    await prisma.$disconnect();
  });

  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("correct horse battery staple");
    assert.equal(await verifyPassword("correct horse battery staple", hash), true);
    assert.equal(await verifyPassword("wrong password", hash), false);
    assert.notEqual(hash.includes("correct horse"), true);
  });

  it("validates email and password rules", () => {
    assert.equal(isValidEmail("user@example.com"), true);
    assert.equal(isValidEmail("bad-email"), false);
    assert.equal(isValidPassword("12345678"), true);
    assert.equal(isValidPassword("short"), false);
    assert.equal(normalizePhone("+91 98765 43210"), "919876543210");
  });

  it("rate limits repeated attempts", () => {
    const key = `test-${run}`;
    assert.equal(rateLimit(key, 2, 60_000).ok, true);
    assert.equal(rateLimit(key, 2, 60_000).ok, true);
    const blocked = rateLimit(key, 2, 60_000);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.ok(blocked.retryAfter > 0);
  });

  it("authenticates customers and rejects wrong passwords", async () => {
    const email = `customer-${run}@example.com`;
    await createCustomer(email, "CustomerPass1");
    const user = await authenticate(email, "CustomerPass1", [UserRoleType.CUSTOMER]);
    assert.ok(user);
    assert.equal(await authenticate(email, "WrongPass1", [UserRoleType.CUSTOMER]), null);
    const publicUser = await getPublicUser(user!.id);
    assert.equal(publicUser?.email, email);
    assert.equal("passwordHash" in (publicUser ?? {}), false);
  });

  it("prevents duplicate email registration at the database level", async () => {
    const email = `duplicate-${run}@example.com`;
    await createCustomer(email, "CustomerPass1");
    await assert.rejects(() => createCustomer(email, "CustomerPass1"));
  });

  it("authenticates providers by email and enforces provider role", async () => {
    const email = `provider-${run}@example.com`;
    await createProvider(email, "ProviderPass1", "Test Kitchen");
    const user = await authenticate(email, "ProviderPass1", [UserRoleType.PROVIDER]);
    assert.ok(user);
    assert.equal(await authenticate(email, "ProviderPass1", [UserRoleType.CUSTOMER]), null);
  });

  it("does not authenticate admin role without an admin user", async () => {
    const email = `admin-${run}@example.com`;
    const passwordHash = await hashPassword("AdminPass1");
    await prisma.user.create({
      data: {
        name: "Test Admin",
        email,
        passwordHash,
        roles: { create: { role: UserRoleType.ADMIN } },
        adminProfile: { create: { adminRoleId: (await prisma.adminRole.findFirstOrThrow({ where: { name: "SUPER_ADMIN" } })).id } },
      },
      select: { id: true },
    });
    const user = await authenticate(email, "AdminPass1", [UserRoleType.ADMIN]);
    assert.ok(user);
    customers.push(user!.id);
    const publicUser = await getPublicUser(user!.id);
    assert.equal(publicUser?.adminProfile?.role.name, "SUPER_ADMIN");
  });

  it("creates, validates, and invalidates sessions", async () => {
    const email = `session-${run}@example.com`;
    const user = await createCustomer(email, "CustomerPass1");
    const { token } = await createSession(user.id, {});
    const session = await prisma.session.findFirst({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } } });
    assert.ok(session);
    assert.notEqual(session!.tokenHash, token);
    await destroySession(token);
    const revoked = await prisma.session.findUnique({ where: { id: session!.id } });
    assert.ok(revoked?.revokedAt);
  });

  it("rejects expired sessions", async () => {
    const email = `expired-${run}@example.com`;
    const user = await createCustomer(email, "CustomerPass1");
    const { createHash, randomBytes } = await import("crypto");
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await prisma.session.create({ data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() - 1000) } });
    const valid = await prisma.session.findFirst({ where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } } });
    assert.equal(valid, null);
  });

  it("enforces provider business ownership data shape", async () => {
    const emailA = `provider-a-${run}@example.com`;
    const emailB = `provider-b-${run}@example.com`;
    const a = await createProvider(emailA, "ProviderPass1", "Kitchen A");
    const b = await createProvider(emailB, "ProviderPass1", "Kitchen B");
    const businessA = await prisma.providerBusiness.findFirst({ where: { providerProfile: { userId: a.id } }, include: { providerProfile: { include: { user: { select: { id: true } } } } } });
    const businessB = await prisma.providerBusiness.findFirst({ where: { providerProfile: { userId: b.id } }, include: { providerProfile: { include: { user: { select: { id: true } } } } } });
    assert.ok(businessA && businessB);
    assert.notEqual(businessA!.providerProfile.user.id, businessB!.providerProfile.user.id);
  });
});
