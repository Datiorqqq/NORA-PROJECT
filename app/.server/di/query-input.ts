import { calendarDate, utcMillis } from "./date-helpers";
import type { DiQuery } from "./types";

export type AssignmentKey = { courseId: string; assignmentId: string };
export type PlanningTask = AssignmentKey & {
  requirement: "required" | "completed" | "unknown";
  remainingMinutes: number | null;
  prerequisites: AssignmentKey[] | null;
};
type Interval = { startUtc: string; endUtc: string };
export type StudyQuery = {
  kind: "study_plan";
  timezone: string;
  horizonEndUtc: string;
  availability: Interval[] | null;
  tasks: PlanningTask[];
};
export type DiRequest = DiQuery | StudyQuery;

// Bounds the total input and parsing cost, independently of Content-Length.
const MAX_BODY_BYTES = 64 * 1024;
export class DiInputError extends Error {
  constructor(public readonly status = 400) {
    super("Invalid DI request");
  }
}

function invalid(): never {
  throw new DiInputError();
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return invalid();
  return Object.fromEntries(Object.entries(value));
}

function keys(value: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid();
}

function nonempty(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 256) return invalid();
  return value;
}

function positive(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return invalid();
  return value;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) return invalid();
  return value;
}

function timezone(value: unknown): string {
  const name = nonempty(value);
  new Intl.DateTimeFormat("en", { timeZone: name });
  return name;
}

function timestamp(value: unknown): string {
  const result = nonempty(value);
  utcMillis(result, "timestamp");
  return result;
}

export function assignmentKey(key: AssignmentKey): string {
  return JSON.stringify([key.courseId, key.assignmentId]);
}

function parseKey(value: unknown): AssignmentKey {
  const key = object(value);
  keys(key, ["courseId", "assignmentId"]);
  return { courseId: nonempty(key.courseId), assignmentId: nonempty(key.assignmentId) };
}

function parseTask(value: unknown): PlanningTask {
  const task = object(value);
  keys(task, ["courseId", "assignmentId", "requirement", "remainingMinutes", "prerequisites"]);
  const requirement = task.requirement;
  if (requirement !== "required" && requirement !== "completed" && requirement !== "unknown") {
    return invalid();
  }
  const prerequisites = task.prerequisites === null ? null : list(task.prerequisites).map(parseKey);
  if (prerequisites && new Set(prerequisites.map(assignmentKey)).size !== prerequisites.length) {
    return invalid();
  }
  return {
    courseId: nonempty(task.courseId),
    assignmentId: nonempty(task.assignmentId),
    requirement,
    remainingMinutes: task.remainingMinutes === null ? null : positive(task.remainingMinutes),
    prerequisites,
  };
}

function parseInterval(value: unknown): Interval {
  const interval = object(value);
  keys(interval, ["startUtc", "endUtc"]);
  const startUtc = timestamp(interval.startUtc);
  const endUtc = timestamp(interval.endUtc);
  if (Date.parse(startUtc) >= Date.parse(endUtc)) return invalid();
  return { startUtc, endUtc };
}

function parseStudy(value: Record<string, unknown>): StudyQuery {
  keys(value, ["kind", "timezone", "horizonEndUtc", "availability", "tasks"]);
  const tasks = list(value.tasks).map(parseTask);
  if (new Set(tasks.map(assignmentKey)).size !== tasks.length) return invalid();
  const availability =
    value.availability === null ? null : list(value.availability).map(parseInterval);
  return {
    kind: "study_plan",
    timezone: timezone(value.timezone),
    horizonEndUtc: timestamp(value.horizonEndUtc),
    availability,
    tasks,
  };
}

export function parseDiRequest(input: unknown): DiRequest {
  try {
    const value = object(input);
    if (value.kind === "study_plan") return parseStudy(value);
    const limit = value.limit === undefined ? undefined : positive(value.limit);
    switch (value.kind) {
      case "upcoming":
      case "past_deadlines":
      case "priority":
        keys(value, ["kind", "limit"]);
        return { kind: value.kind, limit };
      case "by_course":
        keys(value, ["kind", "courseId", "limit"]);
        return { kind: value.kind, courseId: nonempty(value.courseId), limit };
      case "by_day": {
        keys(value, ["kind", "localDate", "timezone", "limit"]);
        const localDate = nonempty(value.localDate);
        calendarDate(localDate);
        return { kind: value.kind, localDate, timezone: timezone(value.timezone), limit };
      }
      default:
        return invalid();
    }
  } catch (error) {
    if (error instanceof RangeError) return invalid();
    throw error;
  }
}

export async function readDiRequest(request: Request): Promise<DiRequest> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  ) {
    throw new DiInputError(415);
  }
  const length = request.headers.get("content-length");
  if (length !== null && Number(length) > MAX_BODY_BYTES) throw new DiInputError(413);
  if (!request.body) return invalid();
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new DiInputError(413);
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    const parsed: unknown = JSON.parse(body);
    return parseDiRequest(parsed);
  } catch (error) {
    if (error instanceof DiInputError) throw error;
    return invalid();
  } finally {
    reader.releaseLock();
  }
}
