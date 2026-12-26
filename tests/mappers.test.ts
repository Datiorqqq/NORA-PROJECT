import { describe, expect, it } from "vitest";
import { mapAssignment, dueDateToUTC } from "../app/.server/moodle/mappers";
import type { MoodleAssignment } from "../app/.server/moodle/types";
import { buildSourceUrl } from "../app/.server/moodle/mappers";
import { MoodleInvalidUrlError, MoodleDataError } from "../app/.server/moodle/errors";
describe("dueDateToUtc", () => {
  it("returns null when duedate is 0", () => {
    expect(dueDateToUTC(0)).toBeNull();
  });

  it("returns null when duedate is missing", () => {
    expect(dueDateToUTC(null)).toBeNull();
    expect(dueDateToUTC(undefined)).toBeNull();
  });

  it("converts unix seconds to a UTC string", () => {
    expect(dueDateToUTC(1764583200)).toBe("2025-12-01T10:00:00.000Z");
  });
});
const moodleUrl = "https://moodle.example";
describe("mapAssignment", () => {
  const raw: MoodleAssignment = {
    id: 1,
    cmid: 1,
    course: 11,
    name: "dujevajliviypredmet",
    duedate: 1764583200,
    allowsubmissionsfromdate: 1,
    grade: 67,
  };
  it("maps duedate = 0 to null", () => {
    const result = mapAssignment({ ...raw, duedate: 0 }, moodleUrl);
    expect(result.dueAtUtc).toBeNull();
  });
  it("maps values are valid", () => {
    const result = mapAssignment(raw, moodleUrl);
    expect(result.courseId).toBe("11");
    expect(result.assignmentId).toBe("1");
    expect(result.title).toBe("dujevajliviypredmet");
    expect(result.dueAtUtc).toBe("2025-12-01T10:00:00.000Z");
  });
  it("does not derive submission state from the deadline", () => {
    const result = mapAssignment(raw, moodleUrl);

    expect(result.submissionState).toBe("unknown");
    expect(result.sourceUrl).toBe("https://moodle.example/mod/assign/view.php?id=1");
  });
  it("rejects an id with value 0", () => {
    expect(() => mapAssignment({ ...raw, id: 0 }, moodleUrl)).toThrow(MoodleDataError);
  });
  it("rejects an cmid with value 0", () => {
    expect(() => mapAssignment({ ...raw, cmid: 0 }, moodleUrl)).toThrow(MoodleDataError);
  });
  it("rejects an course with value 0", () => {
    expect(() => mapAssignment({ ...raw, course: 0 }, moodleUrl)).toThrow(MoodleDataError);
  });
  it("rejects an id without a value", () => {
    expect(() => mapAssignment({ ...raw, id: undefined } as never, moodleUrl)).toThrow(
      MoodleDataError,
    );
  });
});

describe("buildSourceUrl", () => {
  it("builds the assignment url", () => {
    expect(buildSourceUrl("https://moodle.example", 5)).toBe(
      "https://moodle.example/mod/assign/view.php?id=5",
    );
  });

  it("ignores a trailing slash", () => {
    expect(buildSourceUrl("https://moodle.example/", 5)).toBe(
      "https://moodle.example/mod/assign/view.php?id=5",
    );
  });

  it("rejects non-https urls", () => {
    expect(() => buildSourceUrl("http://moodle.example", 5)).toThrow(MoodleInvalidUrlError);
  });

  it("rejects invalid urls", () => {
    expect(() => buildSourceUrl("not a url", 5)).toThrow(MoodleInvalidUrlError);
  });
});
