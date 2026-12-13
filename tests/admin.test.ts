import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  PrismaClient,
  UserRoleType,
  AccountStatus,
  ProviderStatus,
  ProviderVerificationStatus,
  ProviderDocumentStatus,
  DocumentType,
  ReviewStatus,
  ComplaintStatus,
  OrderStatus,
  SubscriptionStatus,
  LocationStatus,
} from "../generated/prisma/client";
import { hashPassword } from "../lib/auth/password";
import { createAdmin, updateAdmin, updateRolePermissions, listAdmins, listAdminRoles } from "../lib/admin/admins";
import { createCategory, updateCategory, deleteCategory, listCategories, reorderCategories } from "../lib/admin/categories";
import { createLocation, updateLocation, listLocations } from "../lib/admin/locations";
import { createCoupon, updateCoupon } from "../lib/admin/coupons";
import {
  approveProvider,
  rejectProvider,
  requestVerificationInfo,
  reviewProviderDocument,
  listVerificationRequests,
  getVerificationRequest,
} from "../lib/admin/verification";
import { moderateReview, listReviews, getReview } from "../lib/admin/reviews";
import { updateComplaint, addComplaintNote, listComplaints, getComplaint } from "../lib/admin/complaints";
import { updateOrderStatus, getOrder, listOrders } from "../lib/admin/orders";
import { updateSubscription, getSubscription, listSubscriptions } from "../lib/admin/subscriptions";
import { updateCustomer, getCustomer, listCustomers } from "../lib/admin/customers";
import { updateProvider, getProvider, listProviders } from "../lib/admin/providers";
import { getDashboardStats, getRecentActivity } from "../lib/admin/dashboard";
import { getReportsSummary } from "../lib/admin/reports";
import { upsertSetting, listSettings, deleteSetting } from "../lib/admin/settings";
import { recordAdminAction } from "../lib/admin/shared";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const run = Date.now();
let phoneSeq = 0;

const userIds: string[] = [];
const businessIds: string[] = [];
const categoryIds: string[] = [];
const locationIds: string[] = [];
const couponIds: string[] = [];
const complaintIds: string[] = [];
const reviewIds: string[] = [];
const orderIds: string[] = [];
const subscriptionIds: string[] = [];
const planIds: string[] = [];
const foodItemIds: string[] = [];
const settingKeys: string[] = [];
const adminRoleIds: string[] = [];
let adminUserId = "";

function nextPhone() {
  phoneSeq += 1;
  const suffix = String(phoneSeq).padStart(7, "0");
  return `7${suffix}`.slice(0, 10);
}

async function makeUser(opts: { role: UserRoleType; name?: string; withCustomer?: boolean; withProvider?: boolean }) {
  const passwordHash = await hashPassword("TestPass123");
  const user = await prisma.user.create({
    data: {
      name: opts.name ?? `Test ${opts.role} ${run}`,
      email: `${opts.role.toLowerCase()}-${run}-${phoneSeq}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      phone: `+91${nextPhone()}`,
      passwordHash,
      roles: { create: { role: opts.role } },
      ...(opts.withCustomer ? { customerProfile: { create: { displayName: "Test Customer" } } } : {}),
      ...(opts.withProvider
        ? { providerProfile: { create: { displayName: "Test Provider", phone: nextPhone(), onboardingCompleted: true } } }
        : {}),
    },
    select: { id: true, email: true, providerProfile: { select: { id: true } } },
  });
  userIds.push(user.id);
  return user;
}

async function makeAdminUser(roleName: string) {
  const role = await prisma.adminRole.findUniqueOrThrow({ where: { name: roleName } });
  const user = await prisma.user.create({
    data: {
      name: `Admin ${roleName} ${run}`,
      email: `admin-${roleName.toLowerCase()}-${run}-${Math.random().toString(36).slice(2, 8)}@example.com`,
      passwordHash: await hashPassword("AdminPass123"),
      roles: { create: { role: UserRoleType.ADMIN } },
      adminProfile: { create: { adminRoleId: role.id } },
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user;
}

async function makeBusiness(opts: { status?: ProviderStatus; verification?: ProviderVerificationStatus } = {}) {
  const provider = await makeUser({ role: UserRoleType.PROVIDER, withProvider: true });
  const slug = `test-biz-${run}-${Math.random().toString(36).slice(2, 8)}`;
  const business = await prisma.providerBusiness.create({
    data: {
      providerProfileId: provider.providerProfile!.id,
      slug,
      businessName: `Test Kitchen ${slug}`,
      businessType: "HOME_KITCHEN",
      status: opts.status ?? ProviderStatus.PENDING,
      addressLine1: "1 Test St",
      city: "Ahmedabad",
      state: "Gujarat",
      pincode: "380015",
      country: "India",
    },
    select: { id: true, slug: true, providerProfileId: true },
  });
  businessIds.push(business.id);
  if (opts.verification) {
    await prisma.providerVerification.create({
      data: { providerBusinessId: business.id, status: opts.verification, submittedAt: new Date() },
    });
  }
  return business;
}

function superActor() {
  return { userId: "actor", isSuperAdmin: true, permissions: ["*"] };
}

function limitedActor(permissions: string[]) {
  return { userId: "actor", isSuperAdmin: false, permissions };
}

describe("admin backend", () => {
  before(async () => {
    assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for admin tests");
    const admin = await makeAdminUser("SUPER_ADMIN");
    adminUserId = admin.id;
  });

  after(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.adminActivityLog.deleteMany({ where: { adminUserId: { in: userIds } } });
      await tx.complaintNote.deleteMany({ where: { complaintId: { in: complaintIds } } });
      await tx.complaint.deleteMany({ where: { id: { in: complaintIds } } });
      await tx.review.deleteMany({ where: { id: { in: reviewIds } } });
      await tx.orderStatusHistory.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.order.deleteMany({ where: { id: { in: orderIds } } });
      await tx.subscription.deleteMany({ where: { id: { in: subscriptionIds } } });
      await tx.subscriptionPlan.deleteMany({ where: { id: { in: planIds } } });
      await tx.foodItem.deleteMany({ where: { id: { in: foodItemIds } } });
      await tx.foodCategory.deleteMany({ where: { id: { in: categoryIds } } });
      await tx.location.deleteMany({ where: { id: { in: locationIds } } });
      await tx.coupon.deleteMany({ where: { id: { in: couponIds } } });
      await tx.platformSetting.deleteMany({ where: { key: { in: settingKeys } } });
      await tx.providerBusiness.deleteMany({ where: { id: { in: businessIds } } });
      await tx.adminRolePermission.deleteMany({ where: { adminRoleId: { in: adminRoleIds } } });
      await tx.adminRole.deleteMany({ where: { id: { in: adminRoleIds } } });
      await tx.session.deleteMany({ where: { userId: { in: userIds } } });
      await tx.user.deleteMany({ where: { id: { in: userIds } } });
    });
    await prisma.$disconnect();
  });

  it("returns dashboard stats and recent activity", async () => {
    const stats = await getDashboardStats();
    assert.ok(stats.customers.total >= 0);
    assert.ok(stats.providers.total >= 0);
    assert.ok("orders" in stats);
    const activity = await getRecentActivity(5);
    assert.ok(Array.isArray(activity));
  });

  it("lists, searches and updates customers without exposing secrets or roles", async () => {
    const customer = await makeUser({ role: UserRoleType.CUSTOMER, withCustomer: true });
    const list = await listCustomers(new URLSearchParams({ q: customer.email!, pageSize: "10" }));
    assert.ok(list.data.some((item) => item.id === customer.id));

    const detail = await getCustomer(customer.id);
    assert.equal("passwordHash" in detail, false);
    assert.ok(Array.isArray(detail.addresses));

    const updated = await updateCustomer(customer.id, {
      name: "Renamed Customer",
      displayName: "Renamed",
      adminNotes: "vip",
      status: "SUSPENDED",
      passwordHash: "hacked",
      roles: [{ role: "ADMIN" }],
    });
    assert.equal(updated.name, "Renamed Customer");
    assert.equal(updated.status, "SUSPENDED");

    const afterUpdate = await prisma.user.findUniqueOrThrow({
      where: { id: customer.id },
      select: { passwordHash: true, roles: { select: { role: true } } },
    });
    assert.notEqual(afterUpdate.passwordHash, "hacked");
    assert.ok(!afterUpdate.roles.some((r) => r.role === UserRoleType.ADMIN));
  });

  it("lists and manages provider businesses", async () => {
    const business = await makeBusiness({ status: ProviderStatus.APPROVED });
    const list = await listProviders(new URLSearchParams({ q: business.slug, pageSize: "10" }));
    assert.ok(list.data.some((item) => item.id === business.id));

    const detail = await getProvider(business.slug);
    assert.equal(detail.id, business.id);
    assert.ok("documents" in detail && "verification" in detail);

    const suspended = await updateProvider(business.id, { accountStatus: "DEACTIVATED" });
    assert.equal(suspended.id, business.id);
    const biz = await prisma.providerBusiness.findUniqueOrThrow({ where: { id: business.id } });
    assert.equal(biz.status, ProviderStatus.SUSPENDED);
    const profile = await prisma.providerProfile.findUniqueOrThrow({ where: { id: business.providerProfileId } });
    assert.equal(profile.status, AccountStatus.DEACTIVATED);
  });

  it("approves, rejects and requests info on provider verification", async () => {
    const approveBiz = await makeBusiness({ status: ProviderStatus.PENDING, verification: ProviderVerificationStatus.PENDING });
    await prisma.providerDocument.create({
      data: {
        providerBusinessId: approveBiz.id,
        type: DocumentType.FSSAI,
        title: "FSSAI",
        fileUrl: "https://example.com/fssai.pdf",
        status: ProviderDocumentStatus.UNDER_REVIEW,
      },
    });

    const approved = await approveProvider(approveBiz.id, adminUserId, {});
    assert.equal(approved.status, ProviderStatus.APPROVED);
    assert.equal(approved.isPublished, true);

    const verification = await prisma.providerVerification.findUniqueOrThrow({
      where: { providerBusinessId: approveBiz.id },
    });
    assert.equal(verification.status, ProviderVerificationStatus.VERIFIED);
    assert.equal(verification.reviewedById, adminUserId);
    assert.ok(verification.reviewedAt);

    const doc = await prisma.providerDocument.findFirstOrThrow({ where: { providerBusinessId: approveBiz.id } });
    assert.equal(doc.status, ProviderDocumentStatus.APPROVED);

    // Cannot review a non-pending verification again.
    await assert.rejects(() => approveProvider(approveBiz.id, adminUserId, {}));

    const rejectBiz = await makeBusiness({ status: ProviderStatus.PENDING, verification: ProviderVerificationStatus.PENDING });
    await assert.rejects(() => rejectProvider(rejectBiz.id, adminUserId, {})); // reason required
    const rejected = await rejectProvider(rejectBiz.id, adminUserId, { reason: "Documents unclear" });
    assert.equal(rejected.status, ProviderStatus.REJECTED);
    const rejVerification = await prisma.providerVerification.findUniqueOrThrow({
      where: { providerBusinessId: rejectBiz.id },
    });
    assert.equal(rejVerification.status, ProviderVerificationStatus.REJECTED);
    assert.equal(rejVerification.rejectionReason, "Documents unclear");

    const infoBiz = await makeBusiness({ status: ProviderStatus.PENDING, verification: ProviderVerificationStatus.PENDING });
    const info = await requestVerificationInfo(infoBiz.id, adminUserId, { notes: "Need clearer PAN card" });
    assert.equal(info.status, ProviderVerificationStatus.INFO_REQUESTED);
    assert.equal(info.infoRequestedNotes, "Need clearer PAN card");

    const pendingList = await listVerificationRequests(new URLSearchParams({ status: "REJECTED" }));
    assert.ok(pendingList.data.some((item) => item.providerBusiness.id === rejectBiz.id));

    const detail = await getVerificationRequest(infoBiz.id);
    assert.equal(detail.id, infoBiz.id);
  });

  it("reviews provider documents with reasons", async () => {
    const business = await makeBusiness({ status: ProviderStatus.PENDING, verification: ProviderVerificationStatus.PENDING });
    const doc = await prisma.providerDocument.create({
      data: {
        providerBusinessId: business.id,
        type: DocumentType.PAN,
        title: "PAN",
        fileUrl: "https://example.com/pan.pdf",
        status: ProviderDocumentStatus.UNDER_REVIEW,
      },
      select: { id: true },
    });
    await assert.rejects(() => reviewProviderDocument(business.id, doc.id, adminUserId, { status: "REJECTED" }));
    const reviewed = await reviewProviderDocument(business.id, doc.id, adminUserId, {
      status: "REJECTED",
      reason: "Illegible scan",
    });
    assert.equal(reviewed.status, ProviderDocumentStatus.REJECTED);
    assert.equal(reviewed.rejectionReason, "Illegible scan");
    assert.ok(reviewed.reviewedAt);
  });

  it("manages food categories including safe deletion", async () => {
    const created = await createCategory({ name: `Admin Cat ${run}`, description: "test", sortOrder: 999 });
    categoryIds.push(created.id);
    assert.ok(created.slug.length > 0);

    const dupSlug = await createCategory({ name: `Admin Cat ${run}` });
    categoryIds.push(dupSlug.id);
    assert.notEqual(dupSlug.slug, created.slug);

    const updated = await updateCategory(created.id, { isActive: false, sortOrder: 5 });
    assert.equal(updated.isActive, false);
    assert.equal(updated.sortOrder, 5);

    await reorderCategories({ items: [{ id: created.id, sortOrder: 7 }, { id: dupSlug.id, sortOrder: 8 }] });
    const after = await prisma.foodCategory.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(after.sortOrder, 7);

    const list = await listCategories(new URLSearchParams({ q: `Admin Cat ${run}` }));
    assert.ok(list.data.length >= 2);

    // Unreferenced category is hard-deleted.
    const temp = await createCategory({ name: `Temp Cat ${run}` });
    categoryIds.push(temp.id);
    const deleted = await deleteCategory(temp.id);
    assert.equal((deleted as { deleted?: boolean }).deleted, true);
    categoryIds.splice(categoryIds.indexOf(temp.id), 1);

    // Referenced category is only deactivated.
    const refBiz = await makeBusiness({ status: ProviderStatus.APPROVED });
    const refCategory = await createCategory({ name: `Ref Cat ${run}` });
    categoryIds.push(refCategory.id);
    const item = await prisma.foodItem.create({
      data: {
        providerBusinessId: refBiz.id,
        categoryId: refCategory.id,
        name: `Item ${run}`,
        slug: `item-${run}`,
        price: 100,
        isPublished: true,
      },
      select: { id: true },
    });
    foodItemIds.push(item.id);
    const softDeleted = await deleteCategory(refCategory.id);
    assert.equal((softDeleted as { deactivated?: boolean }).deactivated, true);
    const stillThere = await prisma.foodCategory.findUniqueOrThrow({ where: { id: refCategory.id } });
    assert.ok(stillThere.deletedAt);
    assert.equal(stillThere.isActive, false);
  });

  it("manages locations with hierarchy rules", async () => {
    const state = await createLocation({ type: "STATE", name: `Test State ${run}` });
    locationIds.push(state.id);
    const city = await createLocation({ type: "CITY", name: `Test City ${run}`, parentId: state.id });
    locationIds.push(city.id);
    const area = await createLocation({ type: "AREA", name: `Test Area ${run}`, parentId: city.id });
    locationIds.push(area.id);
    const pincode = await createLocation({ type: "PINCODE", name: "380099", pincode: "380099", parentId: area.id });
    locationIds.push(pincode.id);

    await assert.rejects(() =>
      createLocation({ type: "AREA", name: "Bad", parentId: pincode.id })
    );
    await assert.rejects(() => createLocation({ type: "PINCODE", name: "123", pincode: "123", parentId: area.id }));

    const updated = await updateLocation(area.id, { status: "INACTIVE", sortOrder: 3 });
    assert.equal(updated.status, LocationStatus.INACTIVE);

    const flat = await listLocations(new URLSearchParams({ flat: "true", type: "PINCODE" }));
    assert.ok(Array.isArray(flat.data));
  });

  it("validates and manages coupons", async () => {
    const code = `TEST${run}`.slice(0, 30);
    const coupon = await createCoupon(
      { code, discountType: "PERCENT", discountValue: 10, minOrderAmount: 100, maxDiscountAmount: 50, usageLimit: 100 },
      adminUserId
    );
    couponIds.push(coupon.id);
    assert.equal(coupon.status, "ACTIVE");

    await assert.rejects(() =>
      createCoupon({ code: `BAD${run}`.slice(0, 30), discountType: "PERCENT", discountValue: 150 }, adminUserId)
    );
    await assert.rejects(() =>
      createCoupon(
        { code: `BAD2${run}`.slice(0, 30), discountType: "FLAT", discountValue: 10, startDate: "2030-01-10", endDate: "2030-01-01" },
        adminUserId
      )
    );
    await assert.rejects(() => createCoupon({ code, discountType: "FLAT", discountValue: 10 }, adminUserId));

    const updated = await updateCoupon(coupon.id, { status: "PAUSED", discountValue: 15 });
    assert.equal(updated.status, "PAUSED");
    assert.equal(Number(updated.discountValue), 15);

    await assert.rejects(() => updateCoupon(coupon.id, { discountType: "PERCENT", discountValue: 500 }));
  });

  it("moderates reviews with audit reasons", async () => {
    const customer = await makeUser({ role: UserRoleType.CUSTOMER, withCustomer: true });
    const business = await makeBusiness({ status: ProviderStatus.APPROVED });
    const review = await prisma.review.create({
      data: { customerId: customer.id, providerBusinessId: business.id, rating: 1, comment: "bad", status: ReviewStatus.PENDING },
      select: { id: true },
    });
    reviewIds.push(review.id);

    await assert.rejects(() => moderateReview(review.id, { status: "HIDDEN" }));
    const hidden = await moderateReview(review.id, { status: "HIDDEN", reason: "Abusive language" });
    assert.equal(hidden.status, ReviewStatus.HIDDEN);
    const restored = await moderateReview(review.id, { status: "VISIBLE" });
    assert.equal(restored.status, ReviewStatus.VISIBLE);

    const list = await listReviews(new URLSearchParams({ status: "VISIBLE" }));
    assert.ok(list.data.some((item) => item.id === review.id));
    const detail = await getReview(review.id);
    assert.equal(detail.id, review.id);
  });

  it("manages complaints with assignment, status and notes", async () => {
    const customer = await makeUser({ role: UserRoleType.CUSTOMER, withCustomer: true });
    const admin = await makeAdminUser("SUPPORT_AGENT");
    const business = await makeBusiness({ status: ProviderStatus.APPROVED });
    const complaint = await prisma.complaint.create({
      data: {
        complaintNumber: `CMP-${run}`,
        reporterId: customer.id,
        providerBusinessId: business.id,
        category: "ORDER_QUALITY",
        priority: "HIGH",
        status: ComplaintStatus.OPEN,
        subject: "Cold food",
        description: "Food arrived cold",
      },
      select: { id: true },
    });
    complaintIds.push(complaint.id);

    const assigned = await updateComplaint(complaint.id, {
      assignedToId: admin.id,
      status: "IN_PROGRESS",
      priority: "MEDIUM",
    });
    assert.equal(assigned.status, ComplaintStatus.IN_PROGRESS);
    assert.equal(assigned.assignedTo?.id, admin.id);

    await assert.rejects(() => updateComplaint(complaint.id, { assignedToId: customer.id }));

    const note = await addComplaintNote(complaint.id, admin.id, { body: "Contacted provider", isInternal: true });
    assert.equal(note.body, "Contacted provider");

    const resolved = await updateComplaint(complaint.id, { status: "RESOLVED", resolution: "Refund issued" });
    assert.equal(resolved.status, ComplaintStatus.RESOLVED);
    assert.equal(resolved.resolution, "Refund issued");

    const detail = await getComplaint(complaint.id);
    assert.equal(detail.notes.length, 1);
    const list = await listComplaints(new URLSearchParams({ status: "RESOLVED" }));
    assert.ok(list.data.some((item) => item.id === complaint.id));
  });

  it("manages order status with history", async () => {
    const customer = await makeUser({ role: UserRoleType.CUSTOMER, withCustomer: true });
    const business = await makeBusiness({ status: ProviderStatus.APPROVED });
    const order = await prisma.order.create({
      data: {
        orderNumber: `ORD-${run}`,
        customerId: customer.id,
        providerBusinessId: business.id,
        fulfillment: "DELIVERY",
        serviceDate: new Date(),
        subtotal: 200,
        total: 220,
      },
      select: { id: true },
    });
    orderIds.push(order.id);

    const confirmed = await updateOrderStatus(order.id, adminUserId, { status: "CONFIRMED" });
    assert.equal(confirmed.status, OrderStatus.CONFIRMED);
    await assert.rejects(() => updateOrderStatus(order.id, adminUserId, { status: "DELIVERED" }));
    const detail = await getOrder(order.id);
    assert.equal(detail.statusHistory.length, 1);
    assert.equal(detail.statusHistory[0].status, OrderStatus.CONFIRMED);
    assert.equal(detail.statusHistory[0].changedBy?.id, adminUserId);

    const list = await listOrders(new URLSearchParams({ status: "CONFIRMED" }));
    assert.ok(list.data.some((item) => item.id === order.id));
  });

  it("manages subscription status", async () => {
    const customer = await makeUser({ role: UserRoleType.CUSTOMER, withCustomer: true });
    const business = await makeBusiness({ status: ProviderStatus.APPROVED });
    const plan = await prisma.subscriptionPlan.create({
      data: {
        providerBusinessId: business.id,
        name: `Plan ${run}`,
        slug: `plan-${run}`,
        durationDays: 30,
        mealsPerDay: 2,
        totalMeals: 60,
        price: 3000,
        isPublished: true,
      },
      select: { id: true },
    });
    planIds.push(plan.id);
    const subscription = await prisma.subscription.create({
      data: {
        customerId: customer.id,
        providerBusinessId: business.id,
        planId: plan.id,
        status: SubscriptionStatus.PENDING,
        fulfillment: "DELIVERY",
        startDate: new Date(),
        planName: `Plan ${run}`,
        planDurationType: "CUSTOM",
        planDurationDays: 30,
        planMealsPerDay: 2,
        planDaysPerWeek: 7,
        planTotalMeals: 60,
        planPrice: 3000,
        pricePerMeal: 50,
        totalAmount: 3000,
      },
      select: { id: true },
    });
    subscriptionIds.push(subscription.id);

    const activated = await updateSubscription(subscription.id, { status: "ACTIVE" });
    assert.equal(activated.status, "ACTIVE");
    const cancelled = await updateSubscription(subscription.id, { status: "CANCELLED", cancellationReason: "test" });
    assert.equal(cancelled.status, "CANCELLED");
    assert.ok(cancelled.cancelledAt);
    await assert.rejects(() => updateSubscription(subscription.id, { status: "ACTIVE" }));

    const detail = await getSubscription(subscription.id);
    assert.equal(detail.id, subscription.id);
    assert.ok(Array.isArray(detail.meals));
    const list = await listSubscriptions(new URLSearchParams({ status: "CANCELLED" }));
    assert.ok(list.data.some((item) => item.id === subscription.id));
  });

  it("provisions admins with privilege-escalation guards", async () => {
    const roles = await listAdminRoles();
    const supportRole = roles.find((r) => r.name === "SUPPORT_AGENT")!;
    const opsRole = roles.find((r) => r.name === "OPERATIONS_ADMIN")!;

    // Super admin can provision an admin with a generated password.
    const created = await createAdmin(
      { name: "New Agent", email: `agent-${run}@example.com`, roleId: supportRole.id },
      superActor()
    );
    assert.ok(created.id);
    assert.ok(created.temporaryPassword);
    userIds.push(created.id);
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: created.id },
      select: { passwordHash: true, roles: { select: { role: true } }, adminProfile: { select: { adminRoleId: true } } },
    });
    assert.notEqual(stored.passwordHash, created.temporaryPassword);
    assert.ok(stored.roles.some((r) => r.role === UserRoleType.ADMIN));
    assert.equal(stored.adminProfile?.adminRoleId, supportRole.id);

    // Duplicate email rejected.
    await assert.rejects(() =>
      createAdmin({ name: "Dup", email: `agent-${run}@example.com`, roleId: supportRole.id }, superActor())
    );

    // Non-super admin cannot assign SUPER_ADMIN.
    const superRole = roles.find((r) => r.name === "SUPER_ADMIN")!;
    await assert.rejects(() =>
      createAdmin({ name: "Escalation", email: `esc-${run}@example.com`, roleId: superRole.id }, limitedActor(["admin.roles.manage"]))
    );

    // Non-super admin cannot grant a role carrying permissions they lack.
    await assert.rejects(() =>
      createAdmin({ name: "Escalation2", email: `esc2-${run}@example.com`, roleId: opsRole.id }, limitedActor(["users.view"]))
    );

    const admins = await listAdmins(new URLSearchParams({ q: `agent-${run}` }));
    assert.ok(admins.data.some((a) => a.id === created.id));
  });

  it("protects SUPER_ADMIN accounts and role permissions", async () => {
    const roles = await listAdminRoles();
    const superRole = roles.find((r) => r.name === "SUPER_ADMIN")!;
    const supportRole = roles.find((r) => r.name === "SUPPORT_AGENT")!;

    const target = await makeAdminUser("SUPPORT_AGENT");

    // SUPER_ADMIN role permissions cannot be modified even by a super admin.
    await assert.rejects(() =>
      updateRolePermissions(superRole.id, { permissionIds: [] }, superActor())
    );

    // A non-super admin cannot modify a system role's permissions.
    await assert.rejects(() =>
      updateRolePermissions(supportRole.id, { permissionIds: [] }, limitedActor(["admin.permissions.manage", "complaints.manage", "support.manage", "users.view", "providers.view", "orders.view", "subscriptions.view", "payments.view", "reviews.moderate", "notifications.manage"]))
    );

    // Custom role can be managed by a super admin.
    const permission = await prisma.adminPermission.findFirstOrThrow({ where: { key: "users.view" } });
    const customRole = await prisma.adminRole.create({
      data: { name: `CUSTOM_${run}`, description: "test", isSystem: false },
      select: { id: true },
    });
    adminRoleIds.push(customRole.id);
    const updated = await updateRolePermissions(customRole.id, { permissionIds: [permission.id] }, superActor());
    assert.equal(updated?.rolePermissions.length, 1);

    // Non-super admin cannot grant permissions they do not hold on a custom role.
    const settingsPermission = await prisma.adminPermission.findFirstOrThrow({ where: { key: "settings.manage" } });
    await assert.rejects(() =>
      updateRolePermissions(customRole.id, { permissionIds: [permission.id, settingsPermission.id] }, limitedActor(["admin.permissions.manage", "users.view"]))
    );

    // Self-deactivation is blocked.
    const selfAdmin = await makeAdminUser("SUPER_ADMIN");
    await assert.rejects(() =>
      updateAdmin(selfAdmin.id, { status: "DEACTIVATED" }, { userId: selfAdmin.id, isSuperAdmin: true, permissions: ["*"] })
    );

    // Non-super admin cannot change a SUPER_ADMIN's role.
    await assert.rejects(() =>
      updateAdmin(selfAdmin.id, { roleId: supportRole.id }, limitedActor(["admin.roles.manage"]))
    );

    // Deactivating a non-super admin works.
    const deactivated = await updateAdmin(target.id, { status: "SUSPENDED" }, superActor());
    assert.equal(deactivated?.adminProfile?.status, "SUSPENDED");
  });

  it("records admin activity logs without secrets", async () => {
    const admin = await makeAdminUser("SUPER_ADMIN");
    await recordAdminAction({
      adminUserId: admin.id,
      action: "test.sensitive",
      entityType: "Test",
      entityId: "1",
      metadata: { password: "secret", token: "abc", note: "ok" },
    });
    const log = await prisma.adminActivityLog.findFirstOrThrow({
      where: { adminUserId: admin.id, action: "test.sensitive" },
      orderBy: { createdAt: "desc" },
    });
    const metadata = log.metadata as Record<string, unknown>;
    assert.equal(metadata.password, undefined);
    assert.equal(metadata.token, undefined);
    assert.equal(metadata.note, "ok");
  });

  it("manages platform settings", async () => {
    const key = `test.setting.${run}`;
    settingKeys.push(key);
    const created = await upsertSetting(key, { value: { enabled: true }, group: "test", description: "d" }, adminUserId);
    assert.equal(created.key, key);
    const updated = await upsertSetting(key, { value: "v2" }, adminUserId);
    assert.equal(updated.value, "v2");
    const list = await listSettings(new URLSearchParams({ group: "test" }));
    assert.ok(list.data.some((s) => s.key === key));
    await deleteSetting(key);
    settingKeys.splice(settingKeys.indexOf(key), 1);
    await assert.rejects(() => deleteSetting(key));
  });

  it("returns reports summary", async () => {
    const summary = await getReportsSummary(new URLSearchParams());
    assert.ok(summary.customers.total >= 0);
    assert.ok(summary.providers.total >= 0);
    assert.ok("orders" in summary && "subscriptions" in summary);
  });
});
