import { utcMillis } from "./date-helpers";

// Internal mathematical input, not a second Moodle/DI boundary contract (#28).
// The caller supplies only confirmed remaining work; completed prerequisites are removed.
export type LocalStudyTask = {
  id: string;
  dueAtUtc: string | null;
  remainingMinutes: number | null;
  prerequisiteIds: readonly string[] | null;
};

type FreeInterval = { startUtc: string; endUtc: string };

export type LocalStudyProblem = {
  tasks: readonly LocalStudyTask[];
  asOfUtc: string;
  horizonEndUtc: string;
  // Net free time, after excluding occupied intervals. Null means unknown.
  availability: readonly FreeInterval[] | null;
};

type Window = { start: number; end: number };
type Job = { id: string; deadline: number; minutes: number; prerequisiteIds: readonly string[] };
type StudyBlock = FreeInterval & { taskId: string };
type Reason = "not_evaluated" | "insufficient_time_before_limit" | "objective_or_dependency";

export type LocalStudyPlan = {
  status: "ok" | "partial" | "insufficient_data" | "unsupported";
  reason: "missing_inputs" | "local_task_limit" | null;
  missing: readonly string[];
  blocks: readonly StudyBlock[];
  selectedIds: readonly string[];
  deferred: readonly { taskId: string; reason: Reason }[];
  availableMinutes: number | null;
  requiredMinutes: number | null;
  capacityDeficitMinutes: number | null;
  method: "exact_subset";
  objective: "maximize_completed_by_deadline_or_horizon";
};

const MINUTE_MS = 60_000;
// 2^15 states; larger or stochastic problems belong to the future advanced DI level.
const MAX_LOCAL_TASKS = 15;

function windowsFor(intervals: readonly FreeInterval[], start: number, end: number): Window[] {
  const ranges = intervals
    .map((interval) => ({
      start: utcMillis(interval.startUtc, "startUtc"),
      end: utcMillis(interval.endUtc, "endUtc"),
    }))
    .sort((a, b) => a.start - b.start);
  let previousEnd = -Infinity;
  const windows: Window[] = [];
  for (const range of ranges) {
    if (range.start >= range.end || range.start < previousEnd) {
      throw new RangeError("Invalid or overlapping availability");
    }
    previousEnd = range.end;
    const clippedStart = Math.ceil(Math.max(start, range.start) / MINUTE_MS);
    const clippedEnd = Math.floor(Math.min(end, range.end) / MINUTE_MS);
    if (clippedStart < clippedEnd) windows.push({ start: clippedStart, end: clippedEnd });
  }
  return windows;
}

function readJobs(tasks: readonly LocalStudyTask[]): { jobs: Job[]; missing: string[] } {
  const jobs: Job[] = [];
  const missing: string[] = [];
  const ids = new Set<string>();
  for (const task of tasks) {
    if (!task.id.trim() || ids.has(task.id)) throw new RangeError("Invalid or duplicate task id");
    ids.add(task.id);
    const minutes = task.remainingMinutes;
    if (minutes !== null && (!Number.isSafeInteger(minutes) || minutes <= 0)) {
      throw new RangeError("Invalid remainingMinutes");
    }
    const deadline =
      task.dueAtUtc === null ? null : utcMillis(task.dueAtUtc, "dueAtUtc") / MINUTE_MS;
    const prerequisiteIds = task.prerequisiteIds;
    if (minutes === null) missing.push(`${task.id}:remainingMinutes`);
    if (deadline === null) missing.push(`${task.id}:dueAtUtc`);
    if (prerequisiteIds === null) missing.push(`${task.id}:prerequisiteIds`);
    if (minutes !== null && deadline !== null && prerequisiteIds !== null) {
      jobs.push({ id: task.id, deadline: Math.floor(deadline), minutes, prerequisiteIds });
    }
  }
  for (const task of tasks) {
    if (task.prerequisiteIds?.some((id) => !ids.has(id))) {
      missing.push(`${task.id}:unresolved_prerequisite`);
    }
  }
  jobs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { jobs, missing: missing.sort() };
}

function capacityBefore(windows: readonly Window[], deadline: number): number {
  return windows.reduce((sum, w) => sum + Math.max(0, Math.min(w.end, deadline) - w.start), 0);
}

function prerequisiteMasks(jobs: readonly Job[]): number[] {
  const indices = new Map(jobs.map((job, index) => [job.id, index]));
  const masks = jobs.map((job) => {
    let mask = 0;
    for (const id of job.prerequisiteIds) {
      const index = indices.get(id);
      if (index === undefined) throw new RangeError("Unresolved prerequisite");
      mask |= 1 << index;
    }
    return mask;
  });
  let visited = 0;
  for (let pass = 0; pass < jobs.length; pass++) {
    for (let i = 0; i < jobs.length; i++) {
      if ((visited & masks[i]) === masks[i]) visited |= 1 << i;
    }
  }
  if (visited !== (1 << jobs.length) - 1) throw new RangeError("Cyclic prerequisites");
  return masks;
}

/**
 * For a fixed subset, consumed free minutes are independent of its execution order.
 * A reachable subset can therefore be extended using only its elapsed work and prerequisite mask.
 * Every accepted extension finishes by its own deadline; no future information is used.
 */
function optimize(jobs: readonly Job[], windows: readonly Window[]): Job[] {
  const masks = prerequisiteMasks(jobs);
  const capacities = jobs.map((job) => capacityBefore(windows, job.deadline));
  const size = 1 << jobs.length;
  const last = new Int32Array(size).fill(-1);
  const minutes = new Float64Array(size);
  const counts = new Uint8Array(size);
  let best = 0;

  for (let mask = 0; mask < size; mask++) {
    if (mask !== 0 && last[mask] === -1) continue;
    if (
      counts[mask] > counts[best] ||
      (counts[mask] === counts[best] && minutes[mask] < minutes[best])
    ) {
      best = mask;
    }
    for (let i = 0; i < jobs.length; i++) {
      const bit = 1 << i;
      const next = mask | bit;
      if (next === mask || last[next] !== -1) continue;
      if ((mask & masks[i]) !== masks[i]) continue;
      const finish = minutes[mask] + jobs[i].minutes;
      if (finish > capacities[i]) continue;
      last[next] = i;
      minutes[next] = finish;
      counts[next] = counts[mask] + 1;
    }
  }

  const order: Job[] = [];
  for (let mask = best; mask !== 0; ) {
    const index = last[mask];
    order.push(jobs[index]);
    mask ^= 1 << index;
  }
  return order.reverse();
}

function allocate(jobs: readonly Job[], windows: readonly Window[]): StudyBlock[] {
  const blocks: StudyBlock[] = [];
  let index = 0;
  let cursor = windows[0]?.start ?? 0;
  for (const job of jobs) {
    let remaining = job.minutes;
    while (remaining > 0) {
      const window = windows[index];
      if (!window) throw new Error("Planner capacity invariant violated");
      const end = Math.min(window.end, cursor + remaining);
      blocks.push({
        taskId: job.id,
        startUtc: new Date(cursor * MINUTE_MS).toISOString(),
        endUtc: new Date(end * MINUTE_MS).toISOString(),
      });
      remaining -= end - cursor;
      cursor = end;
      if (cursor === window.end) {
        index++;
        cursor = windows[index]?.start ?? cursor;
      }
    }
  }
  return blocks;
}

function notEvaluated(
  problem: LocalStudyProblem,
  status: "insufficient_data" | "unsupported",
  missing: readonly string[],
): LocalStudyPlan {
  return {
    status,
    reason: status === "unsupported" ? "local_task_limit" : "missing_inputs",
    missing,
    blocks: [],
    selectedIds: [],
    deferred: problem.tasks.map((task) => ({ taskId: task.id, reason: "not_evaluated" })),
    availableMinutes: null,
    requiredMinutes: null,
    capacityDeficitMinutes: null,
    method: "exact_subset",
    objective: "maximize_completed_by_deadline_or_horizon",
  };
}

/** No network, AI, probabilities, release dates, future locks or automatic submission inference. */
export function planLocalStudy(problem: LocalStudyProblem): LocalStudyPlan {
  const start = utcMillis(problem.asOfUtc, "asOfUtc");
  const end = utcMillis(problem.horizonEndUtc, "horizonEndUtc");
  if (end <= start) throw new RangeError("Invalid planning horizon");
  const { jobs, missing } = readJobs(problem.tasks);
  if (problem.availability === null) {
    return notEvaluated(problem, "insufficient_data", [...missing, "availability"]);
  }
  const windows = windowsFor(problem.availability, start, end);
  if (missing.length) return notEvaluated(problem, "insufficient_data", missing);
  if (jobs.length > MAX_LOCAL_TASKS) return notEvaluated(problem, "unsupported", []);

  const availableMinutes = capacityBefore(windows, Infinity);
  const requiredMinutes = jobs.reduce((sum, job) => sum + job.minutes, 0);
  if (!Number.isSafeInteger(requiredMinutes)) throw new RangeError("Invalid total work");
  const order = optimize(jobs, windows);
  const selectedIds = order.map((job) => job.id);
  const selected = new Set(selectedIds);
  const deferred = jobs
    .filter((job) => !selected.has(job.id))
    .map((job) => ({
      taskId: job.id,
      reason:
        job.minutes > capacityBefore(windows, job.deadline)
          ? ("insufficient_time_before_limit" as const)
          : ("objective_or_dependency" as const),
    }));

  return {
    status: deferred.length ? "partial" : "ok",
    reason: null,
    missing: [],
    blocks: allocate(order, windows),
    selectedIds,
    deferred,
    availableMinutes,
    requiredMinutes,
    capacityDeficitMinutes: Math.max(0, requiredMinutes - availableMinutes),
    method: "exact_subset",
    objective: "maximize_completed_by_deadline_or_horizon",
  };
}
