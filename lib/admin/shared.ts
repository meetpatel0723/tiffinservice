import { prisma } from "@/lib/prisma";
import type { AuthUser } from "@/lib/auth/session";
import { isRecord, str } from "@/lib/auth/validation";
import { badRequest } from "@/lib/auth/errors";

export const SUPER_ADMIN_ROLE_NAME = "SUPER_ADMIN";

export function adminActor(user: AuthUser) {
  const permissions =
    user.adminProfile?.role.rolePermissions.map((item) => item.permission.key) ?? [];
  return {
    userId: user.id,
    isSuperAdmin: user.adminProfile?.role.name === SUPER_ADMIN_ROLE_NAME,
    permissions,
  };
}

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export type PageParams = {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
};

export function parsePageParams(searchParams: URLSearchParams): PageParams {
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const rawSize = Number.parseInt(searchParams.get("pageSize") ?? searchParams.get("limit") ?? String(DEFAULT_PAGE_SIZE), 10);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.isFinite(rawSize) ? rawSize : DEFAULT_PAGE_SIZE));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function paginated<T>(items: T[], total: number, params: PageParams) {
  return {
    data: items,
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export function searchString(searchParams: URLSearchParams, key = "q") {
  return str(searchParams.get(key)).slice(0, 120);
}

export function enumParam<T extends string>(
  searchParams: URLSearchParams,
  key: string,
  allowed: ReadonlySet<T>
): T | undefined {
  const value = str(searchParams.get(key)).toUpperCase();
  if (!value) return undefined;
  return allowed.has(value as T) ? (value as T) : undefined;
}

export function dateParam(searchParams: URLSearchParams, key: string): Date | undefined {
  const value = str(searchParams.get(key));
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw badRequest(`Invalid ${key} date`);
  return date;
}

export function dateRangeParams(searchParams: URLSearchParams) {
  return { from: dateParam(searchParams, "from"), to: dateParam(searchParams, "to") };
}

export function requireBody(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  return body;
}

export function optionalStringField(
  body: Record<string, unknown>,
  field: string,
  max = 500
): string | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") throw badRequest(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return trimmed || null;
}

export function requiredStringField(body: Record<string, unknown>, field: string, max = 500): string {
  const value = optionalStringField(body, field, max);
  if (!value) throw badRequest(`${field} is required`);
  return value;
}

export function optionalIntField(
  body: Record<string, unknown>,
  field: string,
  options?: { min?: number; max?: number }
): number | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(num)) throw badRequest(`${field} must be an integer`);
  if (options?.min !== undefined && num < options.min) throw badRequest(`${field} must be at least ${options.min}`);
  if (options?.max !== undefined && num > options.max) throw badRequest(`${field} must be at most ${options.max}`);
  return num;
}

export function optionalBoolField(body: Record<string, unknown>, field: string): boolean | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw badRequest(`${field} must be a boolean`);
  return value;
}

export function optionalMoneyField(body: Record<string, unknown>, field: string): number | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) throw badRequest(`${field} must be a non-negative number`);
  return Math.round(num * 100) / 100;
}

export function enumField<T extends string>(
  body: Record<string, unknown>,
  field: string,
  allowed: ReadonlySet<T>,
  options?: { required?: boolean }
): T | null | undefined {
  const value = body[field];
  if (value === undefined) return options?.required ? undefined : undefined;
  if (value === null) {
    if (options?.required) throw badRequest(`${field} is required`);
    return null;
  }
  const normalized = String(value).toUpperCase();
  if (!allowed.has(normalized as T)) throw badRequest(`${field} must be one of: ${[...allowed].join(", ")}`);
  return normalized as T;
}

export function dateField(body: Record<string, unknown>, field: string): Date | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw badRequest(`${field} must be a valid date`);
  return date;
}

export async function recordAdminAction(params: {
  adminUserId: string;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}) {
  // Never persist secrets or sensitive payloads in the audit trail.
  const metadata = params.metadata ? sanitizeMetadata(params.metadata) : undefined;
  await prisma.adminActivityLog.create({
    data: {
      adminUserId: params.adminUserId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: metadata as never,
      ipAddress: params.ipAddress?.slice(0, 120),
    },
  });
}

const SENSITIVE_KEYS = /password|token|secret|hash|session|authorization|fileUrl|storageKey/i;

function sanitizeMetadata(value: unknown, depth = 0): unknown {
  if (depth > 4) return undefined;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitizeMetadata(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.test(key)) continue;
      out[key] = sanitizeMetadata(item, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") return value.slice(0, 500);
  return value;
}
