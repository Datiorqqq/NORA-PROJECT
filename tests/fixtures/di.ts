import type {
  Assignment,
  AssignmentKey,
  PlanningItem,
  StudyPlanInput,
} from "../../app/.server/di/types";

export const key = (assignmentId: string, courseId = "c1"): AssignmentKey => ({
  courseId,
  assignmentId,
});

export const assignment = (assignmentId: string, courseId = "c1"): Assignment => ({
  ...key(assignmentId, courseId),
  title: assignmentId,
  dueAtUtc: "2026-12-03T10:00:00Z",
  sourceUrl: null,
  submissionState: "unknown",
});

export const item = (assignmentId: string, dependencies: AssignmentKey[] = []): PlanningItem => ({
  key: key(assignmentId),
  requirement: "required",
  duration: { minMinutes: 15, typicalMinutes: 30, maxMinutes: 45, source: "user_estimate" },
  dependencies,
});

export const interval = {
  startUtc: "2026-12-02T10:00:00Z",
  endUtc: "2026-12-02T12:00:00Z",
};

export const studyInput = (): StudyPlanInput => ({
  asOfUtc: "2026-12-01T10:00:00Z",
  timezone: "Europe/Warsaw",
  assignments: [assignment("a"), assignment("b")],
  query: {
    operation: "study_plan",
    horizonEndUtc: "2026-12-03T10:00:00Z",
    planning: [item("a"), item("b", [key("a")])],
    availability: { status: "known", intervals: [interval] },
    occupied: [],
    lockedBlocks: [],
  },
});
