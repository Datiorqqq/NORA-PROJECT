import { callMoodle } from "./moodleClient";
import type {
  MoodleSiteInfo,
  MoodleCourse,
  MoodleAssignmentResponse,
  MoodleAssignmentResult,
  MoodleAssignment,
} from "./types";
import { MoodleDataError } from "./errors";

export async function getOwnUserId(): Promise<number> {
  const siteInfo = await callMoodle<MoodleSiteInfo>("core_webservice_get_site_info");
  return siteInfo.userid;
}

export async function getOwnCourses(): Promise<MoodleCourse[]> {
  const newUserid = await getOwnUserId();
  const userCourseInfo = await callMoodle<MoodleCourse[]>("core_enrol_get_users_courses", {
    userid: newUserid,
  });
  return userCourseInfo;
}

export async function getOwnAssignments(): Promise<MoodleAssignmentResult> {
  const courses = await getOwnCourses();
  if (courses.length === 0) return { assignments: [], omitted: { count: 0, reason: [] } };
  else {
    const courseId = courses.map((c) => c.id);
    const response = await callMoodle<MoodleAssignmentResponse>("mod_assign_get_assignments", {
      courseids: courseId,
    });
    if (!Array.isArray(response.courses)) {
      throw new MoodleDataError("invalidresponse", "Moodle returned no courses list");
    }
    const assignments: MoodleAssignment[] = [];
    for (const course of response.courses) {
      for (const assignment of course.assignments) {
        assignments.push(assignment);
      }
    }
    const warnings = response.warnings ?? [];
    const reason = [...new Set(warnings.map((w) => w.message))];
    return { assignments, omitted: { count: warnings.length, reason } };
  }
}
