import { CALENDAR_DATE, UTC_TIMESTAMP } from "./constants";

export function utcMillis(value: string, field: string): number {
  if (typeof value !== "string" || !UTC_TIMESTAMP.test(value)) {
    throw new RangeError(`${field} must be an ISO 8601 UTC timestamp`);
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 19) !== value.slice(0, 19)) {
    throw new RangeError(`${field} is not a valid UTC timestamp`);
  }
  return time;
}

export function calendarDate(value: string): void {
  if (typeof value !== "string" || !CALENDAR_DATE.test(value)) {
    throw new RangeError("localDate must have YYYY-MM-DD format");
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError("localDate must be a real calendar date");
  }
}

export function localDay(time: number, formatter: Intl.DateTimeFormat): string {
  const parts = formatter.formatToParts(new Date(time));
  const field = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value;
  return `${field("year")}-${field("month")}-${field("day")}`;
}

