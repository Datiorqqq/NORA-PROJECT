import type { MoodleAssignment } from "./types";
import type { DiAssignment } from "../di/types.ts";
export function dueDateToUTC(duedate: number | null | undefined): string | null {
  if (!duedate) {
    return null;
  }
  return new Date(duedate * 1000).toISOString();
}

export function mapAssignment(a: MoodleAssignment): DiAssignment {
  return {
    courseId: String(a.course),
    assignmentId: String(a.id),
    title: a.name,
    dueAtUtc: dueDateToUTC(a.duedate),
    sourceUrl: null,
    submissionState: "unknown",
  };
}
