// Pure local DI rules. The canonical Moodle/DI models are owned by #28.
// Only the fields consumed by these rules are constrained structurally here.
type DeadlineItem = {
  courseId: string;
  assignmentId: string;
  dueAtUtc: string | null;
};

export type LocalDiQuery =
  | { operation: "upcoming" | "past_deadlines" | "priority"; limit?: number }
  | { operation: "by_course"; courseId: string; limit?: number }
  | { operation: "by_day"; localDate: string; limit?: number };

export type LocalDiResult<T extends DeadlineItem> = {
  operation: LocalDiQuery["operation"];
  status: "ok" | "insufficient_data";
  items: T[];
  asOfUtc: string;
  timezone: string;
  source: "moodle";
  appliedRules: string[];
  warnings: string[];
};

export type LocalDiInput<T extends DeadlineItem> = {
  assignments: readonly T[];
  query: LocalDiQuery;
  asOfUtc: string;
  timezone: string;
};

const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

function utcMillis(value: string, field: string): number {
  if (typeof value !== "string" || !UTC_TIMESTAMP.test(value)) {
    throw new RangeError(`${field} must be an ISO 8601 UTC timestamp`);
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 19) !== value.slice(0, 19)) {
    throw new RangeError(`${field} is not a valid UTC timestamp`);
  }
  return time;
}

function calendarDate(value: string): void {
  if (typeof value !== "string" || !CALENDAR_DATE.test(value)) {
    throw new RangeError("localDate must have YYYY-MM-DD format");
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError("localDate must be a real calendar date");
  }
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

type Dated<T extends DeadlineItem> = { item: T; dueAt: number | null };

function compareDeadlines<T extends DeadlineItem>(
  left: Dated<T>,
  right: Dated<T>,
  descending = false,
): number {
  if (left.dueAt === null) return right.dueAt === null ? compareIds(left.item, right.item) : 1;
  if (right.dueAt === null) return -1;
  const timeOrder = descending ? right.dueAt - left.dueAt : left.dueAt - right.dueAt;
  return timeOrder || compareIds(left.item, right.item);
}

function compareIds(left: DeadlineItem, right: DeadlineItem): number {
  return (
    compareText(left.courseId, right.courseId) || compareText(left.assignmentId, right.assignmentId)
  );
}

function localDay(time: number, formatter: Intl.DateTimeFormat): string {
  const parts = formatter.formatToParts(new Date(time));
  const field = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value;
  return `${field("year")}-${field("month")}-${field("day")}`;
}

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
