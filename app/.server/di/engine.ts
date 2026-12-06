import type { Dated, DeadlineItem, LocalDiInput, LocalDiResult } from "./engine.types";
import { calendarDate, localDay, utcMillis } from "./date-helpers";
import { compareDeadlines } from "./sort-helpers";

export type { LocalDiQuery } from "./engine.types";
/**
 * Compute deterministic deadline facts for assignments already authorized by the caller.
 * Never fetch Moodle data, infer submission state, or generate a study schedule here.
 */
export function runLocalDi<T extends DeadlineItem>({
  assignments,
  query,
  asOfUtc,
  timezone,
}: LocalDiInput<T>): LocalDiResult<T> {
  const asOf = utcMillis(asOfUtc, "asOfUtc");
  if (typeof timezone !== "string" || !timezone.trim()) {
    throw new RangeError("timezone must be a valid IANA timezone");
  }
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit <= 0)) {
    throw new RangeError("limit must be a positive safe integer");
  }

  // Validation and conversion happen once; sorting never mutates the input.
  const entries = assignments.map((item) => {
    if (!item.courseId?.trim() || !item.assignmentId?.trim()) {
      throw new RangeError("courseId and assignmentId must be non-empty");
    }
    return {
      item,
      dueAt: item.dueAtUtc === null ? null : utcMillis(item.dueAtUtc, "dueAtUtc"),
    };
  });

  const unknownDates = entries.filter((entry) => entry.dueAt === null).length;
  const warnings = unknownDates ? [`missing_due_dates:${unknownDates}`] : [];
  let selected: Dated<T>[];
  let rules: string[];
  let needsKnownDate = false;
  let descending = false;

  switch (query.operation) {
    case "upcoming":
      needsKnownDate = true;
      selected = entries.filter((entry) => entry.dueAt !== null && entry.dueAt >= asOf);
      rules = ["Known deadlines at or after asOfUtc; earliest first"];
      break;
    case "past_deadlines":
      needsKnownDate = true;
      descending = true;
      selected = entries.filter((entry) => entry.dueAt !== null && entry.dueAt < asOf);
      rules = [
        "Known deadlines before asOfUtc; most recent first",
        "A past deadline does not prove that the assignment was not submitted",
      ];
      break;
    case "priority":
      needsKnownDate = true;
      selected = entries.filter((entry) => entry.dueAt !== null && entry.dueAt >= asOf);
      rules = [
        "Priority means earliest known upcoming deadline, not predicted importance",
        "Equal deadlines break ties by courseId, then assignmentId",
      ];
      break;
    case "by_course":
      if (typeof query.courseId !== "string" || !query.courseId.trim()) {
        throw new RangeError("courseId must be non-empty");
      }
      selected = entries.filter((entry) => entry.item.courseId === query.courseId);
      rules = ["Only filter the caller-authorized assignments by courseId"];
      break;
    case "by_day":
      calendarDate(query.localDate);
      needsKnownDate = true;
      selected = entries.filter(
        (entry) => entry.dueAt !== null && localDay(entry.dueAt, formatter) === query.localDate,
      );
      rules = ["Match the calendar date in the requested timezone, including DST changes"];
      break;
    default:
      throw new RangeError("Unsupported local DI operation");
  }

  selected.sort((left, right) => compareDeadlines(left, right, descending));
  const items = (query.limit === undefined ? selected : selected.slice(0, query.limit)).map(
    (entry) => entry.item,
  );
  return {
    operation: query.operation,
    status:
      needsKnownDate && unknownDates > 0 && unknownDates === entries.length
        ? "insufficient_data"
        : "ok",
    items,
    asOfUtc,
    timezone,
    source: "moodle",
    appliedRules: rules,
    warnings,
  };
}
