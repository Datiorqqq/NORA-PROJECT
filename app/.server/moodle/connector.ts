import { requireStudentSession } from "../session";
import { MoodleDataError } from "./errors";
import { callMoodle } from "./moodleClient";
import type {
  MoodleSiteInfo,
  MoodleCourse,
  MoodleAssignmentResponse,
  MoodleAssignmentResult,
} from "./types";

async function readMoodleUserId(token: string): Promise<number> {
  const { userid } = await callMoodle<MoodleSiteInfo>(token, "core_webservice_get_site_info");
  if (!Number.isSafeInteger(userid) || userid <= 0) throw new MoodleDataError();
  return userid;
}

async function readCourses(token: string): Promise<MoodleCourse[]> {
  const userid = await readMoodleUserId(token);
  const courses = await callMoodle<MoodleCourse[]>(token, "core_enrol_get_users_courses", {
    userid,
  });
  if (
    !Array.isArray(courses) ||
    courses.some((course) => !course || !Number.isSafeInteger(course.id) || course.id <= 0)
  ) {
    throw new MoodleDataError();
  }
  return courses;
}

export async function getOwnUserId(request: Request): Promise<number> {
  const { moodleToken } = await requireStudentSession(request);
  return readMoodleUserId(moodleToken);
}

export async function getOwnCourses(request: Request): Promise<MoodleCourse[]> {
  const { moodleToken } = await requireStudentSession(request);
  return readCourses(moodleToken);
}

export async function getOwnAssignments(request: Request): Promise<MoodleAssignmentResult> {
  const { moodleToken } = await requireStudentSession(request);
  const courses = await readCourses(moodleToken);
  if (!courses.length) return { assignments: [], omitted: { count: 0, reason: [] } };

  const enrolled = new Set(courses.map(({ id }) => id));
  const response = await callMoodle<MoodleAssignmentResponse>(
    moodleToken,
    "mod_assign_get_assignments",
    { courseids: [...enrolled] },
  );
  if (
    !Array.isArray(response.courses) ||
    (response.warnings !== undefined && !Array.isArray(response.warnings))
  ) {
    throw new MoodleDataError();
  }

  const assignments = response.courses.flatMap((course) => {
    if (
      !course ||
      !enrolled.delete(course.id) ||
      !Array.isArray(course.assignments) ||
      course.assignments.some((assignment) => !assignment || assignment.course !== course.id)
    ) {
      throw new MoodleDataError();
    }
    return course.assignments;
  });

  const count = response.warnings?.length ?? 0;
  if (enrolled.size && !count) throw new MoodleDataError();
  const reason = count ? ["Moodle did not return all modules."] : [];
  return { assignments, omitted: { count, reason } };
}
