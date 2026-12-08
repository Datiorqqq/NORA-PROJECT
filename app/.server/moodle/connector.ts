import { callMoodle } from "./moodleClient";
import type {
  MoodleSiteInfo,
  MoodleCourse,
  MoodleAssignment,
  MoodleAssignmentResponse,
} from "./types";
import { MoodlePartialDataError } from "./errors";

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

export async function getOwnAssignments(): Promise<MoodleAssignment[]> {
  const courses = await getOwnCourses();
  if (courses.length === 0) return [];
  else {
    const courseId = courses.map((c) => c.id);
    const response = await callMoodle<MoodleAssignmentResponse>("mod_assign_get_assignments", {
      courseids: courseId,
    });
    if (response.warnings?.length) {
      throw new MoodlePartialDataError(response.warnings?.map((w) => w.warningcode));
    }
    const result: MoodleAssignment[] = [];
    for (const course of response.courses) {
      for (const assignment of course.assignments) {
        result.push(assignment);
      }
    }

    return result;
  }
}
