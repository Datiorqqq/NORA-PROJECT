import { beforeEach, describe, expect, it, vi } from "vitest";
import { getOwnAssignments, getOwnCourses, getOwnUserId } from "../app/.server/moodle/connector";
import { callMoodle } from "../app/.server/moodle/moodleClient";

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
  it("asks Moodle who the student is on every call", async () => {
    vi.mocked(callMoodle)
      .mockResolvedValueOnce({ userid: 111 })
      .mockResolvedValueOnce([{ id: 11 }])
      .mockResolvedValueOnce({ userid: 222 })
      .mockResolvedValueOnce([{ id: 11 }]);

    await getOwnCourses();
    await getOwnCourses();

    expect(callMoodle).toHaveBeenNthCalledWith(2, "core_enrol_get_users_courses", { userid: 111 });
    expect(callMoodle).toHaveBeenNthCalledWith(4, "core_enrol_get_users_courses", { userid: 222 });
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

    expect(result).toEqual({ assignments: [], omitted: { count: 0, reason: [] } });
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

    expect(result.assignments).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(callMoodle).toHaveBeenCalledWith("mod_assign_get_assignments", {
      courseids: [11, 12],
    });
  });
  it("returns available assignments and reports omitted modules when Moodle returns warnings", async () => {
    vi.mocked(callMoodle)
      .mockResolvedValueOnce({ userid: 111502 })
      .mockResolvedValueOnce([{ id: 11 }])
      .mockResolvedValueOnce({
        courses: [{ id: 11, assignments: [{ id: 1 }] }],
        warnings: [
          { warningcode: "1", message: "no access" },
          { warningcode: "1", message: "no access" },
        ],
      });

    const result = await getOwnAssignments();

    expect(result.assignments).toEqual([{ id: 1 }]);
    expect(result.omitted.count).toBe(2);
    expect(result.omitted.reason).toEqual(["no access"]);
  });
});

describe("no warning", () => {
  it("return ommited.count=0 and reason[]", async () => {
    vi.mocked(callMoodle)
      .mockResolvedValueOnce({ userid: 111502 })
      .mockResolvedValueOnce([{ id: 11 }])
      .mockResolvedValueOnce({
        courses: [],
        warnings: [],
      });
    const result = await getOwnAssignments();
    expect(result.omitted.count).toBe(0);
    expect(result.omitted.reason).toEqual([]);
  });
});
