/** One Moodle assignment, normalized as input for local DI. */
export interface DiAssignment {
  courseId: string;
  assignmentId: string;
  title: string;
  /**
   * Deadline as an ISO 8601 UTC timestamp, e.g. "2026-12-15T12:00:00Z".
   * null if there is no deadline (Moodle duedate = 0 or missing).
   * UNIX seconds are converted to UTC once, in the connector, not in DI.
   */
  dueAtUtc: string | null;
  /** Moodle assignment URL, if provided. Origin must be checked server-side. */
  sourceUrl: string | null;
  /** "unknown" until Moodle gives a reliable status. Never derived from the deadline. */
  submissionState: SubmissionState;
}

export type SubmissionState = "unknown" | "submitted" | "not_submitted";

/**
 * Supported DI queries.
 * limit is an optional positive integer (>= 1): max items to return.
 * There is no studentId / moodleUserId: the user comes from the server session.
 */
export type DiQuery =
  /** Future deadlines. */
  | { kind: "upcoming"; limit?: number }
  /** Deadlines already passed. Does not mean "not submitted". */
  | { kind: "past_deadlines"; limit?: number }
  /** One course, chosen by the user from their allowed list. */
  | { kind: "by_course"; courseId: string; limit?: number }
  /** Deadlines on a calendar day (localDate is YYYY-MM-DD) in the given timezone. */
  | { kind: "by_day"; localDate: string; timezone: string; limit?: number }
  /** Ordered by known urgency. */
  | { kind: "priority"; limit?: number };

/**
 * DI result: says where the data came from and which rules picked the items.
 * All time comparisons use absolute UTC timestamps.
 */
export interface DiResult {
  /** The operation that was run (same as the query kind). */
  operation: DiQuery["kind"];
  status: "ok" | "insufficient_data" | "unsupported";
  items: DiAssignment[];
  /** The moment used as "now" (ISO 8601 UTC). */
  asOfUtc: string;
  /** Used for by_day and formatting; does not change the deadline moment. */
  timezone: string;
  source: "moodle";
  /** Rules used to select and order items. */
  appliedRules: string[];
  /** Notes about incomplete or uncertain data. */
  warnings: string[];
}
