export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isValidEmail(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function normalizePhone(value: string) {
  return value.replace(/\D/g, "");
}

export function isValidPhone(phone: string) {
  return /^[6-9]\d{9}$/.test(phone);
}

export function isValidPassword(password: string) {
  return password.length >= 8 && password.length <= 128;
}

export function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "provider"
  );
}
