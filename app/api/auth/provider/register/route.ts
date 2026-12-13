import { randomBytes } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { BusinessType, UserRoleType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";
import { createSessionForRequest, getPublicUser } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session";
import { getClientIp, rateLimit } from "@/lib/auth/rate-limit";
import { isRecord, isValidEmail, isValidPassword, isValidPhone, normalizeEmail, normalizePhone, slugify, str } from "@/lib/auth/validation";
import { handleAuthError, jsonError } from "@/lib/auth/http";

const businessTypes: Record<string, BusinessType> = {
  home_kitchen: BusinessType.HOME_KITCHEN,
  cloud_kitchen: BusinessType.CLOUD_KITCHEN,
  restaurant: BusinessType.RESTAURANT,
  caterer: BusinessType.CATERER,
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) return jsonError(400, "Invalid request body");

    const ownerName = str(body.ownerName);
    const businessName = str(body.businessName);
    const email = normalizeEmail(str(body.email));
    const phone = normalizePhone(str(body.phone));
    const password = str(body.password);
    const confirmPassword = str(body.confirmPassword);
    const businessType = businessTypes[str(body.businessType)];
    const address = str(body.address);
    const city = str(body.city) || "Ahmedabad";
    const pincode = str(body.pincode);
    const agree = body.agree === true;
    const rememberMe = Boolean(body.rememberMe);

    if (ownerName.length < 2 || ownerName.length > 120) return jsonError(400, "Owner name must be 2-120 characters");
    if (businessName.length < 2 || businessName.length > 160) return jsonError(400, "Business name must be 2-160 characters");
    if (!isValidEmail(email)) return jsonError(400, "Enter a valid email");
    if (!isValidPhone(phone)) return jsonError(400, "Enter a valid 10-digit mobile number");
    if (!isValidPassword(password)) return jsonError(400, "Password must be 8-128 characters");
    if (password !== confirmPassword) return jsonError(400, "Passwords do not match");
    if (!businessType) return jsonError(400, "Select a valid business type");
    if (address.length < 5 || address.length > 300) return jsonError(400, "Business address is required");
    if (pincode && !/^\d{6}$/.test(pincode)) return jsonError(400, "Enter a valid 6-digit pincode");
    if (!agree) return jsonError(400, "You must accept the terms");

    const ip = getClientIp(request);
    const limit = rateLimit(`provider-register:${ip}:${email}`, 5, 60 * 60 * 1000);
    if (!limit.ok) return jsonError(429, "Too many registration attempts", { retryAfter: limit.retryAfter });

    const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { phone }] }, select: { id: true } });
    if (existing) return jsonError(409, "An account with this email or phone already exists");

    const passwordHash = await hashPassword(password);
    const created = await prisma.user.create({
      data: {
        name: ownerName,
        email,
        phone,
        passwordHash,
        roles: { create: { role: UserRoleType.PROVIDER } },
        providerProfile: { create: { displayName: businessName, phone, whatsapp: phone, onboardingCompleted: false } },
      },
      select: { id: true, providerProfile: { select: { id: true } } },
    });

    const providerProfileId = created.providerProfile?.id;
    if (!providerProfileId) return jsonError(500, "Failed to create provider profile");

    const baseSlug = slugify(businessName);
    let slug = baseSlug;
    for (let i = 0; i < 5; i += 1) {
      const taken = await prisma.providerBusiness.findUnique({ where: { slug }, select: { id: true } });
      if (!taken) break;
      slug = `${baseSlug}-${randomBytes(3).toString("hex")}`;
    }

    await prisma.providerBusiness.create({
      data: {
        providerProfileId,
        slug,
        businessName,
        businessType,
        addressLine1: address,
        city,
        pincode: pincode || null,
        country: "India",
        homeCook: businessType === BusinessType.HOME_KITCHEN,
      },
    });

    const session = await createSessionForRequest(created.id, request, rememberMe);
    const user = await getPublicUser(created.id);
    const response = NextResponse.json({ user }, { status: 201 });
    setSessionCookie(response, session.token, session.maxAge);
    return response;
  } catch (error) {
    return handleAuthError(error);
  }
}
