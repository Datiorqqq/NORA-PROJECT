import { describe, expect, it } from "vitest";
import { runLocalDi, type LocalDiQuery } from "../app/.server/di/engine";

const asOfUtc = "2026-11-26T12:00:00.000Z";
const timezone = "Europe/Warsaw";

const assignments = [
  {
    courseId: "course-b",
    assignmentId: "b",
    title: "Future B",
    dueAtUtc: "2026-11-27T09:00:00.000Z",
    submissionState: "unknown",
  },
  {
    courseId: "course-a",
    assignmentId: "a",
    title: "Future A",
    dueAtUtc: "2026-11-27T09:00:00.000Z",
    submissionState: "unknown",
  },
  {
    courseId: "course-a",
    assignmentId: "past",
    title: "Past deadline",
    dueAtUtc: "2026-11-26T10:00:00.000Z",
    submissionState: "unknown",
  },
  {
    courseId: "course-b",
    assignmentId: "missing",
    title: "No deadline",
    dueAtUtc: null,
    submissionState: "unknown",
  },
] as const;

function run(query: LocalDiQuery, items = assignments) {
  return runLocalDi({ assignments: items, query, asOfUtc, timezone });
}

describe("Local DI deadline engine", () => {
  it("reports known upcoming deadlines in stable order without inventing missing deadlines", () => {
    const result = run({ operation: "upcoming" });
    expect(result.items.map((item) => item.assignmentId)).toEqual(["a", "b"]);
    expect(result.warnings).toEqual(["missing_due_dates:1"]);
    expect(result.status).toBe("ok");
    expect(result.source).toBe("moodle");
    expect(result.asOfUtc).toBe(asOfUtc);
  });

  it("treats a deadline equal to asOfUtc as upcoming, not past", () => {
    const atBoundary = [{ courseId: "c", assignmentId: "edge", dueAtUtc: asOfUtc }];
    expect(
      runLocalDi({
        assignments: atBoundary,
        query: { operation: "upcoming" },
        asOfUtc,
        timezone,
      }).items.map((item) => item.assignmentId),
    ).toEqual(["edge"]);
    expect(
      runLocalDi({
        assignments: atBoundary,
        query: { operation: "past_deadlines" },
        asOfUtc,
        timezone,
      }).items,
    ).toEqual([]);
  });

  it("reports past deadlines but never claims unknown submissions are overdue-unsubmitted", () => {
    const result = run({ operation: "past_deadlines" });
    expect(result.items.map((item) => item.assignmentId)).toEqual(["past"]);
    expect(result.items[0].submissionState).toBe("unknown");
    expect(result.appliedRules.join(" ")).toContain("does not prove");
  });

  it("prioritizes only known upcoming dates with deterministic tie-breaks and post-sort limit", () => {
    const result = run({ operation: "priority", limit: 1 });
    expect(result.items.map((item) => item.assignmentId)).toEqual(["a"]);
    expect(result.appliedRules.join(" ")).toContain("not predicted importance");
  });

  it("filters only caller-supplied course assignments and retains missing deadlines", () => {
    const result = run({ operation: "by_course", courseId: "course-b" });
    expect(result.items.map((item) => item.assignmentId)).toEqual(["b", "missing"]);
    expect(run({ operation: "by_course", courseId: "unknown" }).items).toEqual([]);
  });

  it("uses calendar dates rather than 24-hour windows at spring DST transition", () => {
    const records = [
      { courseId: "c", assignmentId: "start", dueAtUtc: "2027-03-27T23:15:00Z" },
      { courseId: "c", assignmentId: "end", dueAtUtc: "2027-03-28T21:59:59Z" },
      { courseId: "c", assignmentId: "tomorrow", dueAtUtc: "2027-03-28T22:00:00Z" },
    ];
    const result = runLocalDi({
      assignments: records,
      query: { operation: "by_day", localDate: "2027-03-28" },
      asOfUtc,
      timezone,
    });
    expect(result.items.map((item) => item.assignmentId)).toEqual(["start", "end"]);
  });

  it("handles the 25-hour autumn DST day including repeated local hours", () => {
    const records = [
      { courseId: "c", assignmentId: "early", dueAtUtc: "2027-10-30T22:30:00Z" },
      { courseId: "c", assignmentId: "late", dueAtUtc: "2027-10-31T22:59:59Z" },
      { courseId: "c", assignmentId: "next", dueAtUtc: "2027-10-31T23:00:00Z" },
    ];
    expect(
      runLocalDi({
        assignments: records,
        query: { operation: "by_day", localDate: "2027-10-31" },
        asOfUtc,
        timezone,
      }).items.map((item) => item.assignmentId),
    ).toEqual(["early", "late"]);
  });

  it("does not mutate inputs and returns the same result for the same arguments", () => {
    const frozen = Object.freeze([...assignments]);
    const request = {
      assignments: frozen,
      query: { operation: "priority" } as const,
      asOfUtc,
      timezone,
    };
    expect(runLocalDi(request)).toEqual(runLocalDi(request));
    expect(frozen).toEqual(assignments);
  });

  it("treats all missing deadlines as insufficient data, without substituting 1970", () => {
    const result = runLocalDi({
      assignments: [{ courseId: "c", assignmentId: "missing", dueAtUtc: null }],
      query: { operation: "priority" },
      asOfUtc,
      timezone,
    });
    expect(result.status).toBe("insufficient_data");
    expect(result.items).toEqual([]);
    expect(result.warnings).toEqual(["missing_due_dates:1"]);
  });

  it("handles an empty authorized dataset without fabricating a result", () => {
    const result = runLocalDi({
      assignments: [],
      query: { operation: "priority" },
      asOfUtc,
      timezone,
    });
    expect(result.status).toBe("ok");
    expect(result.items).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it.each([
    [{ operation: "by_day", localDate: "2027-02-29" }, "localDate"],
    [{ operation: "by_day", localDate: "2027-13-01" }, "localDate"],
    [{ operation: "by_course", courseId: " " }, "courseId"],
    [{ operation: "priority", limit: 0 }, "limit"],
    [{ operation: "upcoming", limit: 1.5 }, "limit"],
    [{ operation: "not-an-operation" }, "Unsupported"],
  ])("rejects invalid queries %j", (query, expected) => {
    expect(() =>
      runLocalDi({
        assignments,
        query: query as LocalDiQuery,
        asOfUtc,
        timezone,
      }),
    ).toThrow(expected as string);
  });

  it("rejects bad timestamps, invalid timezone and missing IDs rather than concealing errors", () => {
    expect(() =>
      runLocalDi({
        assignments,
        query: { operation: "upcoming" },
        asOfUtc: "2026-02-30T12:00:00Z",
        timezone,
      }),
    ).toThrow("asOfUtc");
    expect(() =>
      runLocalDi({
        assignments,
        query: { operation: "upcoming" },
        asOfUtc,
        timezone: "Mars/Olympus",
      }),
    ).toThrow();
    expect(() =>
      runLocalDi({
        assignments: [{ courseId: "c", assignmentId: "a", dueAtUtc: "2027-02-30T10:00:00Z" }],
        query: { operation: "upcoming" },
        asOfUtc,
        timezone,
      }),
    ).toThrow("dueAtUtc");
    expect(() =>
      runLocalDi({
        assignments: [{ courseId: "", assignmentId: "a", dueAtUtc: null }],
        query: { operation: "upcoming" },
        asOfUtc,
        timezone,
      }),
    ).toThrow("courseId");
  });
});
