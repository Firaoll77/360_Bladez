/**
 * Translates raw technical, database (Prisma), network, or session errors
 * into clear, actionable messages for customers, barbers, and admins.
 */
export function toUserFriendlyError(
  err: unknown,
  fallback = "Something went wrong. Please try again in a moment."
): string {
  const raw =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : "";

  if (!raw) return fallback;

  const lower = raw.toLowerCase();

  // Database connectivity / timeout
  if (
    lower.includes("p1001") ||
    lower.includes("p1002") ||
    lower.includes("p1008") ||
    lower.includes("p1017") ||
    lower.includes("can't reach database") ||
    lower.includes("connection") ||
    lower.includes("timed out") ||
    lower.includes("econnrefused")
  ) {
    return "We couldn't reach the booking database right now. Please wait a few seconds and try again.";
  }

  // Unique constraint (e.g., duplicate barber PIN)
  if (lower.includes("p2002") || lower.includes("unique constraint")) {
    if (lower.includes("accesscode")) {
      return "That Portal PIN is already assigned to another barber. Please choose a different PIN.";
    }
    return "A record with those details already exists. Please check your input and try again.";
  }

  // Record not found
  if (lower.includes("p2025") || lower.includes("record to update not found")) {
    return "This item could no longer be found. Please refresh the page to see the latest updates.";
  }

  // Prisma / server schema mismatch or internal invocation error
  if (
    lower.includes("prisma") ||
    lower.includes("turbopack") ||
    lower.includes("unknown argument") ||
    lower.includes("invocation") ||
    lower.includes("datasource")
  ) {
    return "The system encountered a temporary server issue while saving. Please refresh the page or try again shortly.";
  }

  // Network / fetch failures
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("load failed") ||
    lower.includes("fetch failed")
  ) {
    return "Network connection lost. Please check your internet connection and try again.";
  }

  // Session / permission errors
  if (lower.includes("unauthorized") || lower.includes("cookie")) {
    return "Your session has expired or you don't have permission to do that. Please sign in again.";
  }

  // If the message is already clean and short (not a stack trace), return it as-is
  if (raw.length <= 220 && !raw.includes("\n    at ")) {
    return raw;
  }

  return fallback;
}
