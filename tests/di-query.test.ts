import { describe, expect, it, vi } from "vitest";
import { createDiAction } from "../app/.server/di/query-action";
import type { DiAuthorization } from "../app/.server/di/query-action";
import { mapAssignment } from "../app/.server/moodle/mappers";
import { MoodleDataError, MoodleHttpError, MoodleTimeoutError } from "../app/.server/moodle/errors";
import { TestAccessError } from "../app/.server/test-moodle-access";

const now = () => new Date("2026-12-07T10:00:00Z");
const origin = "https://moodle.example.test";
const request = (body: unknown, cookie = "A") =>
  new Request("https://nora.example.test/api/di/query", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });

function mapped(id: number, course = 1) {
  return mapAssignment(
    {
      id,
      cmid: id,
      course,
      name: `task-${id}`,
      duedate: Date.parse("2026-12-07T11:00:00Z") / 1000,
      allowsubmissionsfromdate: 0,
      grade: 0,
    },
    origin,
  );
}

function fixture() {
  const a = vi.fn(async () => ({ assignments: [mapped(1)], omittedCount: 0 }));
  const b = vi.fn(async () => ({ assignments: [mapped(2)], omittedCount: 0 }));
  const authorize = vi.fn(async (req: Request): Promise<DiAuthorization> => {
    const cookie = req.headers.get("Cookie");
    if (cookie === "A")
      return { status: "authorized", moodleOrigin: origin, loadOwnAssignments: a };
    if (cookie === "B")
      return { status: "authorized", moodleOrigin: origin, loadOwnAssignments: b };
    return { status: cookie === "denied" ? "forbidden" : "unauthenticated" };
  });
  return { a, b, authorize, action: createDiAction({ authorize, now }) };
}

async function body(response: Response) {
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  return response.json();
}

describe("DI server action (fixture authorization; not live Moodle SSO)", () => {
  it("uses the canonical query and isolates two sessions in the same course", async () => {
    const { action, a, b } = fixture();
    const first = await action({ request: request({ kind: "upcoming" }) });
    const second = await action({ request: request({ kind: "by_course", courseId: "1" }, "B") });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await body(first)).toMatchObject({ operation: "upcoming", items: [mapped(1)] });
    expect(await body(second)).toMatchObject({ operation: "by_course", items: [mapped(2)] });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("fails closed before reading Moodle for missing, forbidden or invalid requests", async () => {
    const { action, a, b } = fixture();
    for (const [cookie, status] of [
      ["missing", 401],
      ["denied", 403],
    ] as const) {
      const response = await action({ request: request({ kind: "priority" }, cookie) });
      expect(response.status).toBe(status);
      await body(response);
    }
    for (const query of [
      { kind: "priority", studentId: "B" },
      { kind: "priority", moodleUserId: 2 },
      { kind: "priority", token: "secret" },
      { kind: "nope" },
      { kind: "upcoming", limit: 0 },
      { kind: "by_day", localDate: "2026-02-30", timezone: "UTC" },
      { kind: "by_day", localDate: "2026-12-07", timezone: "bad/zone" },
    ]) {
      const response = await action({ request: request(query) });
      expect(response.status).toBe(400);
      await body(response);
    }
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });

  it("rejects malformed, oversized and non-JSON requests without Moodle calls", async () => {
    const { action, a } = fixture();
    for (const [content, contentType, status] of [
      ["{", "application/json", 400],
      [" ".repeat(65537), "application/json", 413],
      ["{}", "text/plain", 415],
    ] as const) {
      const req = new Request("https://nora.example.test/api/di/query", {
        method: "POST",
        headers: { "Content-Type": contentType, Cookie: "A" },
        body: content,
      });
      const response = await action({ request: req });
      expect(response.status).toBe(status);
      await body(response);
    }
    expect(a).not.toHaveBeenCalled();
  });

  it("does not turn Moodle failures into successful empty results or leak messages", async () => {
    const { action, a } = fixture();
    for (const [error, status] of [
      [new MoodleHttpError("get", 403), 403],
      [new MoodleTimeoutError("get"), 504],
      [new MoodleDataError("invalidtoken"), 401],
      [new MoodleDataError(), 502],
      [new TestAccessError(401), 401],
      [new TestAccessError(429), 429],
      [new Error("secret"), 502],
    ] as const) {
      a.mockRejectedValueOnce(error);
      const response = await action({ request: request({ kind: "upcoming" }) });
      expect(response.status).toBe(status);
      expect(JSON.stringify(await body(response))).not.toContain("secret");
    }
    a.mockResolvedValueOnce({ assignments: [], omittedCount: 0 });
    const empty = await action({ request: request({ kind: "upcoming" }) });
    expect(empty.status).toBe(200);
    expect(await body(empty)).toMatchObject({ status: "ok", items: [] });
  });

  it("retains authorized partial facts without claiming completeness", async () => {
    const { action, a } = fixture();
    a.mockResolvedValueOnce({ assignments: [mapped(1)], omittedCount: 19 });
    const partial = await action({ request: request({ kind: "upcoming" }) });
    expect(partial.status).toBe(200);
    expect(await body(partial)).toMatchObject({
      status: "insufficient_data",
      items: [mapped(1)],
      warnings: ["moodle_omitted:19"],
    });
    a.mockResolvedValueOnce({ assignments: [], omittedCount: 19 });
    const empty = await action({ request: request({ kind: "upcoming" }) });
    expect(await body(empty)).toMatchObject({ status: "insufficient_data", items: [] });
    a.mockResolvedValueOnce({ assignments: [], omittedCount: -1 });
    expect((await action({ request: request({ kind: "upcoming" }) })).status).toBe(502);
  });

  it("rejects invalid upstream URLs, duplicate assignments and wrong shapes", async () => {
    const { action, a } = fixture();
    a.mockResolvedValueOnce({
      assignments: [{ ...mapped(1), sourceUrl: "https://evil.example/secret" }],
      omittedCount: 0,
    });
    expect((await action({ request: request({ kind: "upcoming" }) })).status).toBe(502);
    a.mockResolvedValueOnce({ assignments: [mapped(1), mapped(1)], omittedCount: 0 });
    expect((await action({ request: request({ kind: "upcoming" }) })).status).toBe(502);
    a.mockResolvedValueOnce({ assignments: [{ ...mapped(1), dueAtUtc: "bad" }], omittedCount: 0 });
    expect((await action({ request: request({ kind: "upcoming" }) })).status).toBe(502);
  });

  it("uses authorized Moodle deadlines and explicit student planning inputs", async () => {
    const { action, a } = fixture();
    const query = {
      kind: "study_plan",
      timezone: "Europe/Warsaw",
      horizonEndUtc: "2026-12-07T11:00:00Z",
      availability: [{ startUtc: "2026-12-07T10:00:00Z", endUtc: "2026-12-07T11:00:00Z" }],
      tasks: [
        {
          courseId: "1",
          assignmentId: "1",
          requirement: "required",
          remainingMinutes: 30,
          prerequisites: [],
        },
      ],
    };
    const response = await action({ request: request(query) });
    expect(response.status).toBe(200);
    expect(await body(response)).toMatchObject({
      status: "ok",
      plan: {
        selectedIds: ['["1","1"]'],
        blocks: [{ startUtc: "2026-12-07T10:00:00.000Z", endUtc: "2026-12-07T10:30:00.000Z" }],
      },
    });
    a.mockResolvedValueOnce({ assignments: [mapped(1)], omittedCount: 19 });
    const partial = await action({ request: request(query) });
    expect(await body(partial)).toMatchObject({
      status: "insufficient_data",
      plan: null,
      warnings: ["moodle_omitted:19"],
    });
    const foreign = await action({ request: request(query, "B") });
    expect(foreign.status).toBe(403);
    const unknown = await action({
      request: request({
        ...query,
        tasks: [{ ...query.tasks[0], requirement: "unknown" }],
      }),
    });
    expect(await body(unknown)).toMatchObject({ status: "insufficient_data", plan: null });
    const missing = await action({
      request: request({ ...query, availability: null }),
    });
    expect(await body(missing)).toMatchObject({ status: "insufficient_data" });
  });
});
