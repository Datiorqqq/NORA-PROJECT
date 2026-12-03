import { describe, expect, it } from "vitest";

import type { DiAssignment, DiResult } from "../app/.server/di/types";
import {
  asOfUtc,
  emptyCourseId,
  taskFive,
  taskFour,
  taskOne,
  taskThree,
  taskTwo,
} from "./fixtures/di";

const allTasks: DiAssignment[] = [taskOne, taskTwo, taskThree, taskFour, taskFive];

describe("DI fixtures", () => {
  it("taskOne deadline ends with Z", () => {
    expect(taskOne.dueAtUtc?.endsWith("Z")).toBe(true);
  });

  it("all fixture deadlines are UTC and parse as valid dates", () => {
    for (const task of allTasks) {
      if (task.dueAtUtc === null) {
        continue;
      }

      expect(task.dueAtUtc.endsWith("Z")).toBe(true);
      expect(Number.isNaN(Date.parse(task.dueAtUtc))).toBe(false);
    }
  });

  it("pairs courseId + assignmentId are unique", () => {
    const addresses: string[] = allTasks.map((task) => `${task.courseId}:${task.assignmentId}`);

    expect(new Set(addresses).size).toBe(allTasks.length);
  });

  it("required fields are not empty", () => {
    for (const task of allTasks) {
      expect(task.courseId.length).toBeGreaterThan(0);
      expect(task.assignmentId.length).toBeGreaterThan(0);
      expect(task.title.length).toBeGreaterThan(0);
    }
  });

  it("emptyCourseId does not appear in any task", () => {
    const hasTaskInEmptyCourse = allTasks.some((task) => task.courseId === emptyCourseId);

    expect(hasTaskInEmptyCourse).toBe(false);
  });
});

describe("DiResult", () => {
  it("example result matches the DiResult type", () => {
    const result: DiResult = {
      operation: "upcoming",
      status: "ok",
      items: [taskOne],
      asOfUtc,
      timezone: "Europe/Kyiv",
      source: "moodle",
      appliedRules: [],
      warnings: [],
    };

    expect(result.source).toBe("moodle");
    expect(result.items).toHaveLength(1);
  });
});

describe("contract rejects invalid values", () => {
  it("unknown operation and submission state do not type-check", () => {
    // @ts-expect-error "foo" is not a valid operation
    const badOperation: DiResult["operation"] = "foo";

    // @ts-expect-error "done" is not a valid submission state
    const badState: DiAssignment["submissionState"] = "done";

    expect(badOperation).toBe("foo");
    expect(badState).toBe("done");
  });
});
