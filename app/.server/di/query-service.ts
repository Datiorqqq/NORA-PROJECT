import { runLocalDi } from "./engine";
import { planLocalStudy } from "./study-planner";
import { utcMillis } from "./date-helpers";
import { assignmentKey, DiInputError } from "./query-input";
import type { DiRequest, StudyQuery } from "./query-input";
import type { DiAssignment, DiResult } from "./types";

// Validate the adapter output and project only canonical fields. Never expose raw Moodle objects.
export function checkedAssignments(
  rows: readonly DiAssignment[],
  moodleOrigin: string,
): DiAssignment[] {
  if (!Array.isArray(rows)) throw new Error("Invalid Moodle dataset");
  const origin = new URL(moodleOrigin);
  if (origin.protocol !== "https:" || origin.username || origin.password) {
    throw new Error("Invalid Moodle origin");
  }
  const seen = new Set<string>();
  return rows.map((row) => {
    const { courseId, assignmentId, title, dueAtUtc, sourceUrl, submissionState } = row;
    if (
      typeof courseId !== "string" ||
      !courseId.trim() ||
      typeof assignmentId !== "string" ||
      !assignmentId.trim() ||
      typeof title !== "string" ||
      !["unknown", "submitted", "not_submitted"].includes(submissionState)
    ) {
      throw new Error("Invalid Moodle assignment");
    }
    if (dueAtUtc !== null) utcMillis(dueAtUtc, "dueAtUtc");
    if (sourceUrl !== null) {
      const url = new URL(sourceUrl);
      if (
        url.origin !== origin.origin ||
        url.username ||
        url.password ||
        url.hash ||
        !url.pathname.endsWith("/mod/assign/view.php") ||
        [...url.searchParams.keys()].some((key) => key !== "id") ||
        url.searchParams.getAll("id").length !== 1 ||
        !/^\d+$/.test(url.searchParams.get("id") ?? "")
      ) {
        throw new Error("Invalid Moodle assignment URL");
      }
    }
    const key = assignmentKey({ courseId, assignmentId });
    if (seen.has(key)) throw new Error("Duplicate Moodle assignment");
    seen.add(key);
    return { courseId, assignmentId, title, dueAtUtc, sourceUrl, submissionState };
  });
}

function studyPlan(query: StudyQuery, assignments: DiAssignment[], asOfUtc: string) {
  const own = new Map(assignments.map((item) => [assignmentKey(item), item]));
  const planning = new Map(query.tasks.map((item) => [assignmentKey(item), item]));
  for (const [id, task] of planning) {
    if (!own.has(id) || task.prerequisites?.some((key) => !own.has(assignmentKey(key)))) {
      throw new DiInputError(403);
    }
  }
  const context = {
    operation: "study_plan",
    source: "moodle",
    asOfUtc,
    timezone: query.timezone,
  } as const;
  if (Date.parse(query.horizonEndUtc) <= Date.parse(asOfUtc)) throw new DiInputError();
  const unknown = query.tasks.filter((item) => item.requirement === "unknown");
  if (unknown.length) {
    return {
      ...context,
      status: "insufficient_data",
      plan: null,
      warnings: unknown.map((item) => `unknown_requirement:${assignmentKey(item)}`),
    };
  }
  const tasks = query.tasks
    .filter((item) => item.requirement === "required")
    .map((item) => {
      const id = assignmentKey(item);
      const assignment = own.get(id);
      if (!assignment) throw new Error("Assignment lookup invariant");
      return {
        id,
        dueAtUtc: assignment.dueAtUtc,
        remainingMinutes: item.remainingMinutes,
        prerequisiteIds:
          item.prerequisites
            ?.map(assignmentKey)
            .filter((key) => planning.get(key)?.requirement !== "completed") ?? null,
      };
    });
  try {
    const plan = planLocalStudy({
      tasks,
      asOfUtc,
      horizonEndUtc: query.horizonEndUtc,
      availability: query.availability,
    });
    return { ...context, status: plan.status, plan, warnings: plan.missing };
  } catch (error) {
    if (error instanceof RangeError) throw new DiInputError();
    throw error;
  }
}

function deadlineResult(
  query: Exclude<DiRequest, StudyQuery>,
  assignments: DiAssignment[],
  asOfUtc: string,
): DiResult {
  const timezone = query.kind === "by_day" ? query.timezone : "UTC";
  switch (query.kind) {
    case "by_course":
      return runLocalDi({
        assignments,
        query: { operation: query.kind, courseId: query.courseId, limit: query.limit },
        asOfUtc,
        timezone,
      });
    case "by_day":
      return runLocalDi({
        assignments,
        query: { operation: query.kind, localDate: query.localDate, limit: query.limit },
        asOfUtc,
        timezone,
      });
    default:
      return runLocalDi({
        assignments,
        query: { operation: query.kind, limit: query.limit },
        asOfUtc,
        timezone,
      });
  }
}

export function executeDiQuery(query: DiRequest, assignments: DiAssignment[], asOfUtc: string) {
  return query.kind === "study_plan"
    ? studyPlan(query, assignments, asOfUtc)
    : deadlineResult(query, assignments, asOfUtc);
}
