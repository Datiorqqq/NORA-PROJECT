import type { MoodleAssignment } from "./types";
import type { DiAssignment } from "../di/types.ts";
import { MoodleDataError, MoodleInvalidUrlError } from "./errors";

export function dueDateToUTC(duedate: number | null | undefined): string | null {
  if (!duedate) {
    return null;
  }
  return new Date(duedate * 1000).toISOString();
}

export function mapAssignment(a: MoodleAssignment, moodleUrl: string): DiAssignment {
  if (!Number.isSafeInteger(a.id) || a.id <= 0) {
    throw new MoodleDataError("invalidassignment", "id has no valid value");
  }
  if (!Number.isSafeInteger(a.course) || a.course <= 0) {
    throw new MoodleDataError("invalidcourse", "course has no valid value");
  }
  if (!Number.isSafeInteger(a.cmid) || a.cmid <= 0) {
    throw new MoodleDataError("invalidcmid", "cmid has no valid value");
  }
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
