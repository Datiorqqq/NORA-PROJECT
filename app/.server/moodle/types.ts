export interface MoodleCourse {
  id: number;
  shortname: string;
  fullname: string;
  startdate: number;
  enddate: number;
  progress: number;
  completed: boolean;
  visible: number;
}

export interface MoodleAssignment {
  id: number;
  cmid: number;
  course: number;
  name: string;
  duedate: number;
  allowsubmissionsfromdate: number;
  grade: number;
}
export interface MoodleAssignmentCourse {
  id: number;
  fullname: string;
  assignments: MoodleAssignment[];
}

export interface MoodleAssignmentResponse {
  courses: MoodleAssignmentCourse[];
  warnings?: MoodleWarning[];
}

export interface MoodleSiteInfo {
  fullname: string;
  userid: number;
}
export interface MoodleWarning {
  warningcode: string;
  message: string;
  item?: string;
  itemid?: number;
}
export interface MoodleAssignmentResult {
  assignments: MoodleAssignment[];
  omitted: { count: number; reason: string[] };
}
