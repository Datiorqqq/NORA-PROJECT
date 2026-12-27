import type { MoodleAssignment } from "./types";
import type { DiAssignment } from "../di/types.ts";
import { MoodleInvalidUrlError } from "./errors";

export function dueDateToUTC(duedate: number | null | undefined): string | null {
  if (!duedate) {
    return null;
  }
  return new Date(duedate * 1000).toISOString();
}

export function mapAssignment(a: MoodleAssignment, moodleUrl: string): DiAssignment {
  return {
    courseId: String(a.course),
    assignmentId: String(a.id),
    title: a.name,
    dueAtUtc: dueDateToUTC(a.duedate),
    sourceUrl: buildSourceUrl(moodleUrl, a.cmid),
    submissionState: "unknown",
  };
}

export function buildSourceUrl(moodleUrl: string, cmid: number): string {
  let base: URL;
  try {
    base = new URL(moodleUrl);
  } catch {
    throw new MoodleInvalidUrlError();
  }
  if (base.protocol !== "https:") {
    throw new MoodleInvalidUrlError();
  }
  return `${base.origin}/mod/assign/view.php?id=${cmid}`;
}
