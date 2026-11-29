import type { Dated, DeadlineItem } from "./engine.types";

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function compareDeadlines<T extends DeadlineItem>(
  left: Dated<T>,
  right: Dated<T>,
  descending = false,
): number {
  if (left.dueAt === null) return right.dueAt === null ? compareIds(left.item, right.item) : 1;
  if (right.dueAt === null) return -1;
  const timeOrder = descending ? right.dueAt - left.dueAt : left.dueAt - right.dueAt;
  return timeOrder || compareIds(left.item, right.item);
}

function compareIds(left: DeadlineItem, right: DeadlineItem): number {
  return (
    compareText(left.courseId, right.courseId) || compareText(left.assignmentId, right.assignmentId)
  );
}

