import { describe, expect, it } from "vitest";
import { validateStudyPlan } from "../app/.server/di/validation";
import { assignment, interval, item, key, studyInput } from "./fixtures/di";

describe("study-plan contract", () => {
  it("accepts known, zero and unknown availability without conflating them", () => {
    const input = studyInput();
    expect(() => validateStudyPlan(input)).not.toThrow();
    for (const availability of [
      { status: "unknown" } as const,
      { status: "known", intervals: [] } as const,
    ]) {
      const candidate = { ...input, query: { ...input.query, availability } };
      expect(() => validateStudyPlan(candidate)).not.toThrow();
    }
  });

  it("preserves unknown estimates and dependencies and missing deadlines", () => {
    const input = studyInput();
    const unknown = { ...item("a"), duration: null, dependencies: null };
    input.assignments = [{ ...assignment("a"), dueAtUtc: null }, assignment("b")];
    input.query.planning = [unknown, item("b")];
    expect(() => validateStudyPlan(input)).not.toThrow();
  });

  it("allows overload, completed work and occupied time without inventing feasibility", () => {
    const input = studyInput();
    const long = {
      ...item("a"),
      duration: {
        minMinutes: 180,
        typicalMinutes: 240,
        maxMinutes: 300,
        source: "observed" as const,
      },
    };
    input.query.planning = [long, { ...item("b"), requirement: "completed" }];
    input.query.occupied = [interval];
    expect(() => validateStudyPlan(input)).not.toThrow();
  });

  it("rejects duplicate assignments and invalid UTC dates", () => {
    const input = studyInput();
    for (const assignments of [
      [assignment("a"), assignment("a")],
      [{ ...assignment("a"), dueAtUtc: "2026-02-30T00:00:00Z" }, assignment("b")],
      [{ ...assignment("a"), courseId: "" }, assignment("b")],
    ]) {
      expect(() => validateStudyPlan({ ...input, assignments })).toThrow(RangeError);
    }
  });

  it("rejects duplicate, unknown and cyclic dependencies", () => {
    const input = studyInput();
    for (const planning of [
      [item("a"), item("a")],
      [item("a", [key("missing")]), item("b")],
      [item("a", [key("b")]), item("b", [key("a")])],
      [item("a", [key("a")]), item("b")],
      [item("a"), item("b", [key("a"), key("a")])],
      [item("missing"), item("b")],
    ]) {
      const candidate = { ...input, query: { ...input.query, planning } };
      expect(() => validateStudyPlan(candidate)).toThrow(RangeError);
    }
  });

  it("rejects invalid duration estimates", () => {
    const input = studyInput();
    const estimates = [
      [60, 30, 45],
      [-1, 30, 45],
      [15, 30, Infinity],
      [15, 30, 25],
    ];
    for (const [minMinutes, typicalMinutes, maxMinutes] of estimates) {
      const duration = { minMinutes, typicalMinutes, maxMinutes, source: "user_estimate" as const };
      input.query.planning = [{ ...item("a"), duration }, item("b")];
      expect(() => validateStudyPlan(input)).toThrow(RangeError);
    }
  });

  it("rejects invalid horizon, timezone and overlapping intervals", () => {
    const input = studyInput();
    expect(() => validateStudyPlan({ ...input, timezone: "not/a/zone" })).toThrow(RangeError);
    const invalidHorizon = studyInput();
    invalidHorizon.query.horizonEndUtc = invalidHorizon.asOfUtc;
    expect(() => validateStudyPlan(invalidHorizon)).toThrow(RangeError);

    const overlappingAvailability = studyInput();
    overlappingAvailability.query.availability = {
      status: "known",
      intervals: [interval, interval],
    };
    expect(() => validateStudyPlan(overlappingAvailability)).toThrow(RangeError);

    const overlappingLocks = studyInput();
    const locks = [
      { ...key("a"), ...interval },
      { ...key("b"), ...interval },
    ];
    overlappingLocks.query.lockedBlocks = locks;
    expect(() => validateStudyPlan(overlappingLocks)).toThrow(RangeError);
  });
});
