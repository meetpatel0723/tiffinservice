import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { isRecord, str } from "@/lib/auth/validation";
import {
  CouponStatus,
  FulfillmentMode,
  MealType,
  FoodType,
  type Prisma,
} from "@/generated/prisma/client";

export const TAX_PERCENT_SETTING_KEY = "orders.tax_percent";
export const DEFAULT_TAX_PERCENT = 0;

const FULFILLMENT_MODES = new Set(Object.values(FulfillmentMode) as string[]);

export function parseFulfillmentMode(value: unknown): FulfillmentMode {
  const mode = str(value).toUpperCase();
  if (!FULFILLMENT_MODES.has(mode)) {
    throw badRequest(`fulfillment must be one of: ${[...FULFILLMENT_MODES].join(", ")}`);
  }
  return mode as FulfillmentMode;
}

export type CheckoutInput = {
  providerBusinessId: string;
  fulfillment: FulfillmentMode;
  addressId?: string | null;
  couponCode?: string | null;
};

export function parseCheckoutInput(body: unknown): CheckoutInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const providerBusinessId = str(body.providerBusinessId);
  if (!providerBusinessId) throw badRequest("providerBusinessId is required");
  return {
    providerBusinessId,
    fulfillment: parseFulfillmentMode(body.fulfillment),
    addressId: body.addressId === undefined || body.addressId === null ? null : str(body.addressId) || null,
    couponCode:
      body.couponCode === undefined || body.couponCode === null
        ? null
        : str(body.couponCode).toUpperCase().slice(0, 60) || null,
  };
}

const round2 = (value: number) => Math.round(value * 100) / 100;

const businessSelect = {
  id: true,
  slug: true,
  businessName: true,
  status: true,
  isPublished: true,
  deletedAt: true,
  deliveryMode: true,
  baseDeliveryFee: true,
  minOrderAmount: true,
  prepTimeMinutes: true,
  avgDeliveryTimeMinutes: true,
} as const;

type Tx = Prisma.TransactionClient | typeof prisma;

async function loadOrderableBusiness(tx: Tx, providerBusinessId: string) {
  const business = await tx.providerBusiness.findUnique({
    where: { id: providerBusinessId },
    select: businessSelect,
  });
  if (!business || business.deletedAt !== null) throw notFound("Provider not found");
  if (business.status !== "APPROVED" || !business.isPublished) {
    throw badRequest("Provider is not accepting orders");
  }
  return business;
}

const cartItemSelect = {
  id: true,
  foodItemId: true,
  quantity: true,
  mealType: true,
  serviceDate: true,
  specialInstructions: true,
  unitPrice: true,
  foodItem: {
    select: {
      id: true,
      name: true,
      description: true,
      price: true,
      foodType: true,
      isAvailable: true,
      isPublished: true,
      deletedAt: true,
      providerBusinessId: true,
      images: { where: { isPrimary: true }, select: { url: true }, take: 1 },
    },
  },
} as const;

export type LoadedCart = {
  cartId: string;
  business: Awaited<ReturnType<typeof loadOrderableBusiness>>;
  items: {
    id: string;
    foodItemId: string;
    name: string;
    description: string | null;
    imageUrl: string | null;
    foodType: FoodType | null;
    unitPrice: number;
    quantity: number;
    mealType: MealType;
    serviceDate: Date;
    specialInstructions: string | null;
    lineTotal: number;
  }[];
  subtotal: number;
};

export async function loadValidatedCart(
  tx: Tx,
  userId: string,
  providerBusinessId: string
): Promise<LoadedCart> {
  const business = await loadOrderableBusiness(tx, providerBusinessId);

  const cart = await tx.cart.findUnique({
    where: { userId },
    select: { id: true, items: { select: cartItemSelect, orderBy: { createdAt: "asc" } } },
  });
  if (!cart || cart.items.length === 0) {
    throw badRequest("Cart is empty");
  }

  const items = cart.items.map((item) => {
    const food = item.foodItem;
    if (
      food.providerBusinessId !== providerBusinessId ||
      !food.isAvailable ||
      !food.isPublished ||
      food.deletedAt !== null
    ) {
      throw badRequest("Cart contains items that are no longer available");
    }
    const unitPrice = Number(food.price);
    return {
      id: item.id,
      foodItemId: item.foodItemId,
      name: food.name,
      description: food.description,
      imageUrl: food.images[0]?.url ?? null,
      foodType: food.foodType,
      unitPrice,
      quantity: item.quantity,
      mealType: item.mealType,
      serviceDate: item.serviceDate,
      specialInstructions: item.specialInstructions,
      lineTotal: round2(unitPrice * item.quantity),
    };
  });

  const subtotal = round2(items.reduce((sum, item) => sum + item.lineTotal, 0));
  return { cartId: cart.id, business, items, subtotal };
}

export function assertFulfillmentSupported(
  business: { deliveryMode: string },
  fulfillment: FulfillmentMode
) {
  if (fulfillment === FulfillmentMode.DELIVERY && business.deliveryMode === "PICKUP") {
    throw badRequest("Provider does not offer delivery");
  }
  if (fulfillment === FulfillmentMode.PICKUP && business.deliveryMode === "DELIVERY") {
    throw badRequest("Provider does not offer pickup");
  }
}

export type AddressSnapshot = {
  id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  pincode: string;
  phone: string | null;
  country: string;
};

async function loadCustomerAddress(tx: Tx, userId: string, addressId: string) {
  const address = await tx.address.findFirst({
    where: { id: addressId, userId },
    select: {
      id: true,
      label: true,
      line1: true,
      line2: true,
      city: true,
      state: true,
      pincode: true,
      phone: true,
      country: true,
    },
  });
  if (!address) throw notFound("Address not found");
  return address;
}

async function resolveDeliveryFee(
  tx: Tx,
  business: { id: string; baseDeliveryFee: unknown; minOrderAmount: unknown },
  address: AddressSnapshot | null
) {
  const baseFee = Number(business.baseDeliveryFee);
  const baseMin = Number(business.minOrderAmount);
  if (!address) {
    return { deliveryFee: 0, minOrderAmount: baseMin, serviceArea: null as null | { id: string; name: string } };
  }

  const areas = await tx.providerServiceArea.findMany({
    where: {
      providerBusinessId: business.id,
      isActive: true,
      deliveryAvailable: true,
      location: { pincode: address.pincode },
    },
    select: {
      id: true,
      deliveryFee: true,
      minOrderAmount: true,
      location: { select: { id: true, name: true, type: true } },
    },
  });

  const configuredAreas = await tx.providerServiceArea.count({
    where: { providerBusinessId: business.id, isActive: true },
  });

  if (configuredAreas === 0) {
    return { deliveryFee: round2(baseFee), minOrderAmount: baseMin, serviceArea: null };
  }
  if (areas.length === 0) {
    throw badRequest("Delivery is not available at the selected address");
  }
  const area = areas[0];
  return {
    deliveryFee: round2(Number(area.deliveryFee)),
    minOrderAmount: Math.max(baseMin, Number(area.minOrderAmount)),
    serviceArea: { id: area.id, name: area.location.name },
  };
}

async function getTaxPercent(tx: Tx) {
  const setting = await tx.platformSetting.findUnique({
    where: { key: TAX_PERCENT_SETTING_KEY },
    select: { value: true },
  });
  const value = setting?.value;
  const percent = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    return DEFAULT_TAX_PERCENT;
  }
  return percent;
}

type CouponValidation =
  | { coupon: null; discountAmount: 0 }
  | {
      coupon: {
        id: string;
        code: string;
        discountType: string;
        discountValue: number;
        maxDiscountAmount: number | null;
        usageLimit: number | null;
      };
      discountAmount: number;
    };

export async function validateCoupon(
  tx: Tx,
  params: {
    code: string | null | undefined;
    providerBusinessId: string;
    subtotal: number;
  }
): Promise<CouponValidation> {
  const code = params.code?.trim().toUpperCase();
  if (!code) return { coupon: null, discountAmount: 0 };

  const coupon = await tx.coupon.findFirst({
    where: { code: { equals: code, mode: "insensitive" } },
    select: {
      id: true,
      code: true,
      providerBusinessId: true,
      discountType: true,
      discountValue: true,
      minOrderAmount: true,
      maxDiscountAmount: true,
      usageLimit: true,
      usedCount: true,
      startDate: true,
      endDate: true,
      status: true,
    },
  });
  if (!coupon) throw badRequest("Invalid coupon code");
  if (coupon.status !== CouponStatus.ACTIVE) throw badRequest("Coupon is not active");

  const now = new Date();
  if (coupon.startDate && coupon.startDate.getTime() > now.getTime()) {
    throw badRequest("Coupon is not yet active");
  }
  if (coupon.endDate && coupon.endDate.getTime() < now.getTime()) {
    throw badRequest("Coupon has expired");
  }
  if (coupon.providerBusinessId && coupon.providerBusinessId !== params.providerBusinessId) {
    throw badRequest("Coupon is not valid for this provider");
  }
  if (Number(coupon.minOrderAmount) > params.subtotal) {
    throw badRequest("Order does not meet the coupon minimum amount");
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    throw badRequest("Coupon usage limit reached");
  }

  const value = Number(coupon.discountValue);
  let discount =
    coupon.discountType === "PERCENT"
      ? round2((params.subtotal * value) / 100)
      : round2(value);
  if (coupon.maxDiscountAmount !== null) {
    discount = Math.min(discount, Number(coupon.maxDiscountAmount));
  }
  discount = Math.min(discount, params.subtotal);
  if (discount <= 0) throw badRequest("Coupon does not provide a discount");

  return {
    coupon: {
      id: coupon.id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: value,
      maxDiscountAmount: coupon.maxDiscountAmount === null ? null : Number(coupon.maxDiscountAmount),
      usageLimit: coupon.usageLimit,
    },
    discountAmount: round2(discount),
  };
}

export type PricingBreakdown = {
  subtotal: number;
  deliveryFee: number;
  discountAmount: number;
  tax: number;
  total: number;
  currency: string;
  taxPercent: number;
  minOrderAmount: number;
  coupon: CouponValidation["coupon"];
};

export async function computePricing(
  tx: Tx,
  params: {
    loaded: LoadedCart;
    fulfillment: FulfillmentMode;
    address: AddressSnapshot | null;
    couponCode?: string | null;
  }
): Promise<PricingBreakdown> {
  const { loaded, fulfillment, address, couponCode } = params;
  assertFulfillmentSupported(loaded.business, fulfillment);

  const delivery = await resolveDeliveryFee(tx, loaded.business, fulfillment === FulfillmentMode.DELIVERY ? address : null);
  if (loaded.subtotal < delivery.minOrderAmount) {
    throw badRequest(
      `Minimum order amount is ${delivery.minOrderAmount.toFixed(2)} for this provider`
    );
  }

  const couponResult = await validateCoupon(tx, {
    code: couponCode,
    providerBusinessId: loaded.business.id,
    subtotal: loaded.subtotal,
  });

  const taxPercent = await getTaxPercent(tx);
  const taxable = round2(loaded.subtotal - couponResult.discountAmount);
  const tax = round2((taxable * taxPercent) / 100);
  const total = round2(
    loaded.subtotal - couponResult.discountAmount + delivery.deliveryFee + tax
  );

  return {
    subtotal: loaded.subtotal,
    deliveryFee: delivery.deliveryFee,
    discountAmount: couponResult.discountAmount,
    tax,
    total,
    currency: "INR",
    taxPercent,
    minOrderAmount: delivery.minOrderAmount,
    coupon: couponResult.coupon,
  };
}

export async function quoteCheckout(userId: string, body: unknown) {
  const input = parseCheckoutInput(body);
  return prisma.$transaction(async (tx) => {
    const loaded = await loadValidatedCart(tx, userId, input.providerBusinessId);
    let address: AddressSnapshot | null = null;
    if (input.fulfillment === FulfillmentMode.DELIVERY) {
      if (!input.addressId) throw badRequest("addressId is required for delivery orders");
      address = await loadCustomerAddress(tx, userId, input.addressId);
    }

    const pricing = await computePricing(tx, {
      loaded,
      fulfillment: input.fulfillment,
      address,
      couponCode: input.couponCode,
    });

    return {
      provider: {
        id: loaded.business.id,
        slug: loaded.business.slug,
        businessName: loaded.business.businessName,
        deliveryMode: loaded.business.deliveryMode,
        prepTimeMinutes: loaded.business.prepTimeMinutes,
        avgDeliveryTimeMinutes: loaded.business.avgDeliveryTimeMinutes,
      },
      fulfillment: input.fulfillment,
      address,
      items: loaded.items,
      ...pricing,
    };
  });
}
