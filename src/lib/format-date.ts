const shortDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

const shortTimeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

const numberFormatter = new Intl.NumberFormat("en-US");

function toDate(value: Date | string | number): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Deterministic UTC date string that renders identically on SSR and client. */
export function formatDate(value: Date | string | number): string {
  const date = toDate(value);
  return date ? shortDateFormatter.format(date) : String(value);
}

/** Deterministic UTC date + time string that renders identically on SSR and client. */
export function formatDateTime(value: Date | string | number): string {
  const date = toDate(value);
  return date ? dateTimeFormatter.format(date) : String(value);
}

/** Deterministic UTC short time string that renders identically on SSR and client. */
export function formatTime(value: Date | string | number): string {
  const date = toDate(value);
  return date ? shortTimeFormatter.format(date) : String(value);
}

/** Deterministic en-US number formatting that renders identically on SSR and client. */
export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}
