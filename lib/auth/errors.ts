export class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter?: number
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export function badRequest(message = "Invalid request") {
  return new AuthError(400, message);
}

export function unauthorized(message = "Authentication required") {
  return new AuthError(401, message);
}

export function forbidden(message = "Forbidden") {
  return new AuthError(403, message);
}

export function notFound(message = "Not found") {
  return new AuthError(404, message);
}

export function conflict(message = "Conflict") {
  return new AuthError(409, message);
}

export function tooManyRequests(message = "Too many requests", retryAfter?: number) {
  return new AuthError(429, message, retryAfter);
}
