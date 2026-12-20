export const errors = {
  INVALID_INPUT: [400, "Check the submitted details."],
  INVALID_LOGIN: [401, "Invalid email or password."],
  UNAUTHENTICATED: [401, "Please sign in."],
  FORBIDDEN: [403, "Access denied."],
  NOT_FOUND: [404, "Record not found."],
  RENEWAL_CHANGED: [409, "Membership or price changed. Refresh before renewing."],
  FULL: [409, "This class is full."],
  KEY_CONFLICT: [409, "This request key was already used."],
  UNAVAILABLE: [409, "This class is unavailable."],
  MEMBERSHIP_REQUIRED: [403, "An active membership is required."],
  TOO_MANY_REQUESTS: [429, "Too many attempts. Please try again later."],
  SERVICE_ERROR: [503, "Service temporarily unavailable."],
} as const;

export class AppError extends Error {
  constructor(readonly code: keyof typeof errors) {
    super(errors[code][1]);
  }
}
