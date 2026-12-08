import { beforeEach, describe, expect, it, vi } from "vitest";
import { getOwnAssignments, getOwnCourses, getOwnUserId } from "../app/.server/moodle/connector";
import { callMoodle } from "../app/.server/moodle/moodleClient";
import { MoodlePartialDataError } from "../app/.server/moodle/errors";

vi.mock("../app/.server/moodle/moodleClient", () => ({
  callMoodle: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
});
describe("getOwnUserId", () => {
  it("returns userid from site info", async () => {
    vi.mocked(callMoodle).mockResolvedValueOnce({ userid: 111502 });

    const result = await getOwnUserId();

    expect(result).toBe(111502);
    expect(callMoodle).toHaveBeenCalledWith("core_webservice_get_site_info");
  });
  it("never asks for courses of another user sharing the same course", async () => {
    const studentA = 111;
    const studentB = 222;

    // токен належить студенту A, тож Moodle каже, що ми A
    vi.mocked(callMoodle)
      .mockResolvedValueOnce({ userid: studentA } as never)
      .mockResolvedValueOnce([{ id: 11 }] as never);

    await getOwnCourses();

    expect(callMoodle).toHaveBeenCalledWith("core_enrol_get_users_courses", {
      userid: studentA,
    });
    expect(callMoodle).not.toHaveBeenCalledWith("core_enrol_get_users_courses", {
      userid: studentB,
    });
  });
});
describe("getOwnCourses", () => {
  it("uses userid from site info to get courses", async () => {
    vi.mocked(callMoodle)
      .mockResolvedValueOnce({ userid: 111502 })
      .mockResolvedValueOnce([{ id: 11 }, { id: 12 }]);

    const result = await getOwnCourses();

    expect(result).toEqual([{ id: 11 }, { id: 12 }]);
    expect(callMoodle).toHaveBeenCalledWith("core_enrol_get_users_courses", {
      userid: 111502,
    });
  });
});
describe("getOwnAssignments", () => {
  it("returns [] and does not ask for assignments when there are no courses", async () => {
    vi.mocked(callMoodle).mockResolvedValueOnce({ userid: 111502 }).mockResolvedValueOnce([]);

    const result = await getOwnAssignments();

    expect(result).toEqual([]);
    // лише get_site_info і get_users_courses, без get_assignments
    expect(callMoodle).toHaveBeenCalledTimes(2);
  });

  it("collects assignments from all courses", async () => {
    vi.mocked(callMoodle)
      .mockResolvedValueOnce({ userid: 111502 })
      .mockResolvedValueOnce([{ id: 11 }, { id: 12 }])
      .mockResolvedValueOnce({
        courses: [
          { id: 11, assignments: [{ id: 1 }, { id: 2 }] },
          { id: 12, assignments: [{ id: 3 }] },
        ],
      });

    const result = await getOwnAssignments();

    expect(result).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(callMoodle).toHaveBeenCalledWith("mod_assign_get_assignments", {
      courseids: [11, 12],
    });
  });

  it("throws when Moodle returns warnings instead of a partial list", async () => {
    vi.mocked(callMoodle)
      .mockResolvedValueOnce({ userid: 111502 })
      .mockResolvedValueOnce([{ id: 11 }])
      .mockResolvedValueOnce({
        courses: [],
        warnings: [{ warningcode: "1", message: "no access" }],
      });

    await expect(getOwnAssignments()).rejects.toThrow(MoodlePartialDataError);
  });
});
