import { isRecord, isValidPhone, normalizePhone, str } from "@/lib/auth/validation";
import { badRequest } from "@/lib/auth/errors";

export type AddressInput = {
  label?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  pincode: string;
  phone?: string | null;
  country?: string;
  latitude?: number | null;
  longitude?: number | null;
  isDefault?: boolean;
};

function optionalString(value: unknown, field: string, max = 200) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw badRequest(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return trimmed || null;
}

function requiredString(value: unknown, field: string, max = 200) {
  const result = optionalString(value, field, max);
  if (!result) throw badRequest(`${field} is required`);
  return result;
}

function optionalCoordinate(value: unknown, field: string) {
  if (value === undefined || value === null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) throw badRequest(`${field} must be a number`);
  return num;
}

export function parseAddressInput(body: unknown, partial = false): AddressInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const input: AddressInput = {
    line1: partial ? (str(body.line1) || "") : requiredString(body.line1, "Address line 1"),
    city: partial ? (str(body.city) || "") : requiredString(body.city, "City"),
    state: partial ? (str(body.state) || "") : requiredString(body.state, "State"),
    pincode: partial ? (str(body.pincode) || "") : requiredString(body.pincode, "Pincode", 20),
  };

  if (partial) {
    // In partial mode, only validate fields that were provided.
    const result: Partial<AddressInput> = {};
    if (body.label !== undefined) result.label = optionalString(body.label, "Label", 60);
    if (body.line1 !== undefined) {
      if (!input.line1) throw badRequest("Address line 1 is required");
      result.line1 = input.line1;
    }
    if (body.line2 !== undefined) result.line2 = optionalString(body.line2, "Address line 2");
    if (body.city !== undefined) {
      if (!input.city) throw badRequest("City is required");
      result.city = input.city;
    }
    if (body.state !== undefined) {
      if (!input.state) throw badRequest("State is required");
      result.state = input.state;
    }
    if (body.pincode !== undefined) {
      if (!input.pincode) throw badRequest("Pincode is required");
      result.pincode = input.pincode;
    }
    if (body.phone !== undefined) {
      const phone = optionalString(body.phone, "Phone", 20);
      if (phone) {
        const normalized = normalizePhone(phone);
        if (!isValidPhone(normalized)) throw badRequest("Enter a valid 10-digit mobile number");
        result.phone = normalized;
      } else {
        result.phone = null;
      }
    }
    if (body.country !== undefined) result.country = optionalString(body.country, "Country", 80) ?? "India";
    if (body.latitude !== undefined) result.latitude = optionalCoordinate(body.latitude, "Latitude");
    if (body.longitude !== undefined) result.longitude = optionalCoordinate(body.longitude, "Longitude");
    if (body.isDefault !== undefined) {
      if (typeof body.isDefault !== "boolean") throw badRequest("isDefault must be a boolean");
      result.isDefault = body.isDefault;
    }
    if (result.pincode !== undefined && !/^\d{6}$/.test(result.pincode)) {
      throw badRequest("Pincode must be a 6-digit number");
    }
    return result as AddressInput;
  }

  input.label = optionalString(body.label, "Label", 60);
  input.line2 = optionalString(body.line2, "Address line 2");

  const phone = optionalString(body.phone, "Phone", 20);
  if (phone) {
    const normalized = normalizePhone(phone);
    if (!isValidPhone(normalized)) throw badRequest("Enter a valid 10-digit mobile number");
    input.phone = normalized;
  } else {
    input.phone = null;
  }

  input.country = optionalString(body.country, "Country", 80) ?? "India";
  input.latitude = optionalCoordinate(body.latitude, "Latitude");
  input.longitude = optionalCoordinate(body.longitude, "Longitude");
  if (body.isDefault !== undefined && typeof body.isDefault !== "boolean") {
    throw badRequest("isDefault must be a boolean");
  }
  input.isDefault = body.isDefault === true;

  if (!/^\d{6}$/.test(input.pincode)) throw badRequest("Pincode must be a 6-digit number");
  if (input.latitude !== null && (input.latitude < -90 || input.latitude > 90)) {
    throw badRequest("Latitude must be between -90 and 90");
  }
  if (input.longitude !== null && (input.longitude < -180 || input.longitude > 180)) {
    throw badRequest("Longitude must be between -180 and 180");
  }

  return input;
}

export type ProfileInput = {
  name?: string;
  phone?: string | null;
  avatarUrl?: string | null;
  displayName?: string | null;
  dateOfBirth?: string | null;
  dietaryPreferences?: unknown;
};

export function parseProfileInput(body: unknown): ProfileInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const input: ProfileInput = {};

  if (body.name !== undefined) {
    const name = str(body.name);
    if (name.length < 2 || name.length > 120) throw badRequest("Name must be 2-120 characters");
    input.name = name;
  }
  if (body.phone !== undefined) {
    const phone = optionalString(body.phone, "Phone", 20);
    if (phone) {
      const normalized = normalizePhone(phone);
      if (!isValidPhone(normalized)) throw badRequest("Enter a valid 10-digit mobile number");
      input.phone = normalized;
    } else {
      input.phone = null;
    }
  }
  if (body.avatarUrl !== undefined) {
    const url = optionalString(body.avatarUrl, "Avatar URL", 500);
    if (url && !/^https?:\/\//i.test(url)) throw badRequest("Avatar URL must be a valid URL");
    input.avatarUrl = url;
  }
  if (body.displayName !== undefined) {
    input.displayName = optionalString(body.displayName, "Display name", 120);
  }
  if (body.dateOfBirth !== undefined) {
    if (body.dateOfBirth === null || body.dateOfBirth === "") {
      input.dateOfBirth = null;
    } else if (typeof body.dateOfBirth === "string" && !Number.isNaN(Date.parse(body.dateOfBirth))) {
      input.dateOfBirth = body.dateOfBirth;
    } else {
      throw badRequest("dateOfBirth must be a valid date");
    }
  }
  if (body.dietaryPreferences !== undefined) {
    const value = body.dietaryPreferences;
    const valid =
      value === null ||
      Array.isArray(value) ||
      (isRecord(value) && Object.values(value).every((v) => typeof v === "string" || typeof v === "boolean" || v === null));
    if (!valid) throw badRequest("dietaryPreferences must be an array or object of simple values");
    input.dietaryPreferences = value;
  }

  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");
  return input;
}

export function parsePageParams(searchParams: URLSearchParams) {
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const pageSizeRaw = parseInt(searchParams.get("pageSize") ?? searchParams.get("limit") ?? "20", 10) || 20;
  const pageSize = Math.min(50, Math.max(1, pageSizeRaw));
  return { page, pageSize, skip: (page - 1) * pageSize };
}
