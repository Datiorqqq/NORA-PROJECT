// Pure local DI rules. The canonical Moodle/DI models are owned by #28.
// Only the fields consumed by these rules are constrained structurally here.
export type DeadlineItem = {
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


export type Dated<T extends DeadlineItem> = { item: T; dueAt: number | null };
