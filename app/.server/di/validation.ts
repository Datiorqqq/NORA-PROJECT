import type {
  AssignmentKey,
  DurationEstimate,
  Interval,
  PlanningItem,
  StudyPlanInput,
} from "./types";

const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function utcMillis(value: string): number {
  const millis = Date.parse(value);
  if (
    !UTC_TIMESTAMP.test(value) ||
    !Number.isFinite(millis) ||
    new Date(millis).toISOString().slice(0, 19) !== value.slice(0, 19)
  ) {
    throw new RangeError("Invalid UTC timestamp");
  }
  return millis;
}

function keyOf(key: AssignmentKey): string {
  if (!key.courseId.trim() || !key.assignmentId.trim()) {
    throw new RangeError("Empty assignment key");
  }
  return JSON.stringify([key.courseId, key.assignmentId]);
}

function uniqueKeys<T>(items: readonly T[], getKey: (item: T) => AssignmentKey): Set<string> {
  const keys = new Set<string>();
  for (const item of items) {
    const id = keyOf(getKey(item));
    if (keys.has(id)) throw new RangeError("Duplicate assignment key");
    keys.add(id);
  }
  return keys;
}

function validateDuration(duration: DurationEstimate | null): void {
  if (duration === null) return;
  const { minMinutes, typicalMinutes, maxMinutes } = duration;
  if (
    ![minMinutes, typicalMinutes, maxMinutes].every((n) => Number.isSafeInteger(n) && n > 0) ||
    minMinutes > typicalMinutes ||
    typicalMinutes > maxMinutes
  ) {
    throw new RangeError("Invalid remaining duration");
  }
}

function validateIntervals(intervals: readonly Interval[], rejectOverlap: boolean): void {
  const ordered = intervals
    .map((i) => ({ start: utcMillis(i.startUtc), end: utcMillis(i.endUtc) }))
    .sort((a, b) => a.start - b.start);
  let previousEnd = -Infinity;
  for (const { start, end } of ordered) {
    if (start >= end || (rejectOverlap && start < previousEnd)) {
      throw new RangeError("Invalid or overlapping intervals");
    }
    previousEnd = Math.max(previousEnd, end);
  }
}

function validateDependencies(planning: readonly PlanningItem[], assignments: Set<string>): void {
  const graph = new Map(planning.map((p) => [keyOf(p.key), p.dependencies?.map(keyOf) ?? []]));
  for (const deps of graph.values()) {
    if (deps.some((dep) => !assignments.has(dep))) throw new RangeError("Unknown dependency");
    if (new Set(deps).size !== deps.length) throw new RangeError("Duplicate dependency");
  }

  const active = new Set<string>();
  const visited = new Set<string>();
  function visit(key: string): void {
    if (active.has(key)) throw new RangeError("Cyclic dependency");
    if (visited.has(key)) return;
    active.add(key);
    for (const dep of graph.get(key) ?? []) visit(dep);
    active.delete(key);
    visited.add(key);
  }

  for (const key of graph.keys()) visit(key);
}

/** Domain invariants for typed input; the HTTP boundary still needs strict parsing in #30. */
export function validateStudyPlan(input: StudyPlanInput): void {
  const { query } = input;
  if (query.operation !== "study_plan") throw new RangeError("Invalid planning operation");
  if (utcMillis(query.horizonEndUtc) <= utcMillis(input.asOfUtc)) {
    throw new RangeError("Invalid planning horizon");
  }
  if (!input.timezone.trim()) throw new RangeError("Empty timezone");
  new Intl.DateTimeFormat("en", { timeZone: input.timezone });
  const assignments = uniqueKeys(input.assignments, (a) => a);
  uniqueKeys(query.planning, (p) => p.key);

  for (const assignment of input.assignments) {
    if (assignment.dueAtUtc !== null) utcMillis(assignment.dueAtUtc);
  }
  for (const item of query.planning) {
    if (!assignments.has(keyOf(item.key))) throw new RangeError("Unknown planning assignment");
    validateDuration(item.duration);
  }

  validateDependencies(query.planning, assignments);
  if (query.availability.status === "known") validateIntervals(query.availability.intervals, true);
  validateIntervals(query.occupied, false);
  validateIntervals(query.lockedBlocks, true);
  for (const block of query.lockedBlocks) {
    if (!assignments.has(keyOf(block))) throw new RangeError("Unknown locked assignment");
  }
}
