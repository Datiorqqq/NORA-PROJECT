export type AssignmentKey = { courseId: string; assignmentId: string };

export type Assignment = AssignmentKey & {
  title: string;
  dueAtUtc: string | null;
  sourceUrl: string | null;
  submissionState: "unknown" | "submitted" | "not_submitted";
};

export type DeadlineQuery =
  | { operation: "upcoming" | "past_deadlines" | "priority"; limit?: number }
  | { operation: "by_course"; courseId: string; limit?: number }
  | { operation: "by_day"; localDate: string; limit?: number };

export type ResultContext = {
  asOfUtc: string;
  timezone: string;
  appliedRules: readonly string[];
  warnings: readonly string[];
};

export type DeadlineResult = ResultContext & {
  operation: DeadlineQuery["operation"];
  status: "ok" | "insufficient_data" | "unsupported";
  items: readonly Assignment[];
  source: "moodle";
};

export type DurationEstimate = {
  minMinutes: number;
  typicalMinutes: number;
  maxMinutes: number;
  source: "user_estimate" | "observed";
};

export type PlanningItem = {
  key: AssignmentKey;
  requirement: "required" | "completed" | "unknown";
  duration: DurationEstimate | null;
  dependencies: readonly AssignmentKey[] | null;
};

export type Interval = { startUtc: string; endUtc: string };
export type StudyBlock = AssignmentKey & Interval;

export type StudyPlanQuery = {
  operation: "study_plan";
  horizonEndUtc: string;
  planning: readonly PlanningItem[];
  availability: { status: "unknown" } | { status: "known"; intervals: readonly Interval[] };
  occupied: readonly Interval[];
  lockedBlocks: readonly StudyBlock[];
};

export type StudyPlanInput = {
  asOfUtc: string;
  timezone: string;
  assignments: readonly Assignment[];
  query: StudyPlanQuery;
};

export type UnplannedReason =
  | "unknown_requirement"
  | "unknown_duration"
  | "unknown_deadline"
  | "unknown_availability"
  | "dependency_unresolved"
  | "insufficient_capacity";

export type StudyPlanResult = ResultContext & {
  operation: "study_plan";
  status: "ok" | "insufficient_data" | "infeasible" | "unsupported";
  blocks: readonly StudyBlock[];
  unplanned: readonly { key: AssignmentKey; reason: UnplannedReason }[];
  assumptions: readonly string[];
  explanations: readonly {
    key: AssignmentKey;
    deadlineUtc: string | null;
    duration: DurationEstimate | null;
    slackMinutes: number | null;
    reasons: readonly string[];
  }[];
  risk: {
    kind: "scenario_estimate";
    expectedMissCount: number;
    scenarioModel: string;
    scenarioCount: number;
  } | null;
};

export type DiQuery = DeadlineQuery | StudyPlanQuery;
export type DiResult = DeadlineResult | StudyPlanResult;
