import { describe, expect, it } from "vitest";
import { planLocalStudy } from "../app/.server/di/study-planner";
import type { LocalStudyProblem, LocalStudyTask } from "../app/.server/di/study-planner";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
const task = (id: string, minutes: number, due: number): LocalStudyTask => ({
  id,
  dueAtUtc: at(due),
  remainingMinutes: minutes,
  prerequisiteIds: [],
});

function problem(tasks: LocalStudyTask[]): LocalStudyProblem {
  return {
    tasks,
    asOfUtc: at(0),
    horizonEndUtc: at(60),
    availability: [{ startUtc: at(0), endUtc: at(60) }],
  };
}

describe("Local study planner", () => {
  it("chooses two feasible completions instead of the earliest long task", () => {
    const input = problem([task("long", 45, 45), task("b", 30, 60), task("c", 30, 60)]);
    const result = planLocalStudy(input);
    expect(result.selectedIds).toEqual(["b", "c"]);
    expect(result.status).toBe("partial");
    expect(result.capacityDeficitMinutes).toBe(45);
    expect(result.deferred).toEqual([{ taskId: "long", reason: "objective_or_dependency" }]);
    expect(result.blocks).toEqual([
      { taskId: "b", startUtc: at(0), endUtc: at(30) },
      { taskId: "c", startUtc: at(30), endUtc: at(60) },
    ]);
  });

  it("honors prerequisites and splits work across free intervals", () => {
    const next = { ...task("a", 20, 60), prerequisiteIds: ["z"] };
    const input = problem([next, task("z", 20, 60)]);
    input.availability = [
      { startUtc: at(0), endUtc: at(15) },
      { startUtc: at(30), endUtc: at(60) },
    ];
    const result = planLocalStudy(input);
    expect(result.selectedIds).toEqual(["z", "a"]);
    expect(result.blocks).toEqual([
      { taskId: "z", startUtc: at(0), endUtc: at(15) },
      { taskId: "z", startUtc: at(30), endUtc: at(35) },
      { taskId: "a", startUtc: at(35), endUtc: at(55) },
    ]);
  });

  it("never schedules beyond a deadline or the planning horizon", () => {
    const input = problem([task("late", 20, 10), task("future", 70, 120)]);
    const result = planLocalStudy(input);
    expect(result.blocks).toEqual([]);
    expect(result.deferred.map((item) => item.reason)).toEqual([
      "insufficient_time_before_limit",
      "insufficient_time_before_limit",
    ]);
  });

  it("distinguishes missing data from zero capacity", () => {
    const input = problem([task("a", 10, 60)]);
    input.availability = [];
    expect(planLocalStudy(input).status).toBe("partial");
    expect(planLocalStudy(input).capacityDeficitMinutes).toBe(10);
    input.availability = null;
    expect(planLocalStudy(input).status).toBe("insufficient_data");
    expect(planLocalStudy(input).capacityDeficitMinutes).toBeNull();
    const unknown = problem([{ ...task("a", 10, 60), remainingMinutes: null }]);
    expect(planLocalStudy(unknown).missing).toEqual(["a:remainingMinutes"]);
    const unresolved = problem([{ ...task("a", 10, 60), prerequisiteIds: ["missing"] }]);
    expect(planLocalStudy(unresolved).status).toBe("insufficient_data");
  });

  it("rejects cyclic dependencies, duplicate IDs and invalid duration", () => {
    const a = { ...task("a", 10, 60), prerequisiteIds: ["b"] };
    const b = { ...task("b", 10, 60), prerequisiteIds: ["a"] };
    expect(() => planLocalStudy(problem([a, b]))).toThrow("Cyclic");
    expect(() => planLocalStudy(problem([a, a]))).toThrow("duplicate");
    expect(() => planLocalStudy(problem([task("a", -1, 60)]))).toThrow("remainingMinutes");
  });

  it("clips availability to the horizon and rejects overlapping intervals", () => {
    const input = problem([task("a", 60, 60)]);
    input.availability = [{ startUtc: at(-30), endUtc: at(90) }];
    expect(planLocalStudy(input).blocks).toEqual([
      { taskId: "a", startUtc: at(0), endUtc: at(60) },
    ]);
    input.availability = [
      { startUtc: at(0), endUtc: at(45) },
      { startUtc: at(30), endUtc: at(60) },
    ];
    expect(() => planLocalStudy(input)).toThrow("overlapping");
  });

  it("returns an explicit limit instead of fabricating an advanced solution", () => {
    const input = problem(Array.from({ length: 16 }, (_, i) => task(String(i), 1, 60)));
    const result = planLocalStudy(input);
    expect(result.status).toBe("unsupported");
    expect(result.reason).toBe("local_task_limit");
    expect(result.blocks).toEqual([]);
  });

  it("returns deterministic decisions for the same tasks regardless of input order", () => {
    const tasks = [task("b", 40, 60), task("a", 40, 60)];
    expect(planLocalStudy(problem(tasks))).toEqual(planLocalStudy(problem([...tasks].reverse())));
    expect(planLocalStudy(problem(tasks)).selectedIds).toEqual(["a"]);
  });
});

// Independent exhaustive permutation oracle on small, continuous, fully known instances.
function oracle(tasks: readonly { minutes: number; due: number }[], elapsed = 0): number {
  let best = 0;
  for (const [index, item] of tasks.entries()) {
    const end = elapsed + item.minutes;
    if (end > Math.min(60, item.due)) continue;
    const remaining = tasks.filter((_, i) => i !== index);
    best = Math.max(best, 1 + oracle(remaining, end));
  }
  return best;
}

it("matches exhaustive oracle across deterministic small instances", () => {
  for (let seed = 0; seed < 100; seed++) {
    const jobs = Array.from({ length: 5 }, (_, i) => ({
      minutes: 5 + ((seed * 7 + i * 11) % 40),
      due: 10 + ((seed * 13 + i * 19) % 60),
    }));
    const tasks = jobs.map((job, i) => task(String(i), job.minutes, job.due));
    expect(planLocalStudy(problem(tasks)).selectedIds.length).toBe(oracle(jobs));
  }
});
