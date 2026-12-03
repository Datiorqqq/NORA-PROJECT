import type { DiAssignment } from "../../app/.server/di/types";

export const asOfUtc = "2026-01-15T12:00:00Z";

//future dl
export const taskOne: DiAssignment = {
  courseId: "12",
  assignmentId: "1",
  title: "laboratorna #5",
  dueAtUtc: "2026-12-15T12:00:00Z",
  sourceUrl: null,
  submissionState: "not_submitted",
};

//no dl
export const taskTwo: DiAssignment = {
  courseId: "12",
  assignmentId: "2",
  title: "subject 2",
  dueAtUtc: null,
  sourceUrl: null,
  submissionState: "unknown",
};
//past dl
export const taskThree: DiAssignment = {
  courseId: "12",
  assignmentId: "3",
  title: "laboratorna #6",
  dueAtUtc: "2025-12-15T12:00:00Z",
  sourceUrl: "https://example.com/",
  submissionState: "submitted",
};
//same dl as taskOne
export const taskFour: DiAssignment = {
  courseId: "23",
  assignmentId: "4",
  title: "subject 4",
  dueAtUtc: "2026-12-15T12:00:00Z",
  sourceUrl: null,
  submissionState: "not_submitted",
};
//one more future dl later then taskOne
export const taskFive: DiAssignment = {
  courseId: "23",
  assignmentId: "5",
  title: "subject 5",
  dueAtUtc: "2027-12-15T12:00:00Z",
  sourceUrl: null,
  submissionState: "not_submitted",
};
//null course
export const emptyCourseId = "67";
