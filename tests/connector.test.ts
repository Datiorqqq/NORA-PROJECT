import { afterEach, expect, it, vi } from "vitest";
import { createStudentAuth, type MoodleAuthProvider } from "../app/.server/auth/student-auth";
import { MoodleDataError } from "../app/.server/moodle/errors";
import { getOwnAssignments, getOwnCourses } from "../app/.server/moodle/connector";
import * as sessions from "../app/.server/session";

const nora = "https://nora.example.test";
const moodle = "https://moodle.example.test";
const tokenA = "fixture-personal-token-A";
const tokenB = "fixture-personal-token-B";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setup() {
  let time = 1_800_000_000_000;
  const revoked = new Set<string>();
  const provider: MoodleAuthProvider = {
    authorizationOrigin: moodle,
    async start({ state }) {
      return `${moodle}/authorize?state=${state}`;
    },
    async complete(query) {
      const studentId = query.get("code") === "A" ? "A" : "B";
      return {
        studentId,
        moodleToken: studentId === "A" ? tokenA : tokenB,
        expiresAt: time + 60_000,
      };
    },
    async verify({ studentId }) {
      return revoked.has(studentId) ? { status: "unauthorized" } : { status: "valid", studentId };
    },
  };
  const auth = createStudentAuth({
    provider,
    origin: nora,
    secret: "s".repeat(32),
    secure: true,
    now: () => time,
  });
  vi.spyOn(sessions, "requireStudentSession").mockImplementation(auth.requireStudentSession);
  vi.stubEnv("MOODLE_BASE_URL", moodle);
  vi.stubEnv("MOODLE_TOKEN", "shared-qa-token");

  async function signIn(student: "A" | "B") {
    const login = await auth.login(
      new Request(nora + "/auth/login", {
        method: "POST",
        headers: { Origin: nora },
      }),
    );
    const target = new URL(login.headers.get("Location")!);
    const params = new URLSearchParams({ state: target.searchParams.get("state")!, code: student });
    const callback = await auth.callback(
      new Request(nora + "/auth/callback?" + params, {
        headers: { Cookie: login.headers.getSetCookie()[0].split(";")[0] },
      }),
    );
    const cookie = callback.headers.getSetCookie()[0].split(";")[0];
    expect(cookie).not.toContain("fixture-personal-token");
    return new Request(nora + "/deadlines?userid=222&wstoken=from-browser", {
      headers: { Cookie: cookie },
    });
  }

  return {
    auth,
    revoked,
    signIn,
    advance: () => {
      time += 60_001;
    },
  };
}

it("uses each verified session token in concurrent Moodle requests for a shared course", async () => {
  const { signIn } = setup();
  const [a, b] = await Promise.all([signIn("A"), signIn("B")]);
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(String(url)).toBe(moodle + "/webservice/rest/server.php");
    expect(init?.redirect).toBe("error");
    expect(init?.method).toBe("POST");
    const body = init?.body as URLSearchParams;
    const token = body.get("wstoken");
    expect([tokenA, tokenB]).toContain(token);
    const userId = token === tokenA ? 111 : 222;
    const courseId = token === tokenA ? 12 : 13;
    if (body.get("wsfunction") === "core_webservice_get_site_info")
      return Response.json({ userid: userId });
    if (body.get("wsfunction") === "core_enrol_get_users_courses") {
      expect(body.get("userid")).toBe(String(userId));
      return Response.json([{ id: 11 }, { id: courseId }]);
    }
    expect(body.get("courseids[0]")).toBe("11");
    expect(body.get("courseids[1]")).toBe(String(courseId));
    return Response.json({
      courses: [{ id: 11, assignments: [{ id: userId, course: 11 }] }],
      warnings: [{ message: token }],
    });
  });
  vi.stubGlobal("fetch", fetcher);
  const [resultA, resultB] = await Promise.all([getOwnAssignments(a), getOwnAssignments(b)]);
  expect(resultA.assignments).toEqual([{ id: 111, course: 11 }]);
  expect(resultB.assignments).toEqual([{ id: 222, course: 11 }]);
  expect(resultA.omitted.count).toBe(1);
  expect(JSON.stringify([resultA, resultB])).not.toContain("fixture-personal-token");
  expect(fetcher).toHaveBeenCalledTimes(6);
});

it("rejects anonymous, revoked, logged-out and expired sessions before fetching Moodle", async () => {
  const { signIn, revoked, advance, auth } = setup();
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const [a, b] = await Promise.all([signIn("A"), signIn("B")]);
  await expect(getOwnCourses(new Request(nora))).rejects.toMatchObject({ status: 401 });
  revoked.add("A");
  await expect(getOwnCourses(a)).rejects.toMatchObject({ status: 401 });
  await auth.logout(
    new Request(nora + "/auth/logout", {
      method: "POST",
      headers: { Origin: nora, Cookie: b.headers.get("Cookie")! },
    }),
  );
  await expect(getOwnCourses(b)).rejects.toMatchObject({ status: 401 });
  const next = await signIn("B");
  advance();
  await expect(getOwnCourses(next)).rejects.toMatchObject({ status: 401 });
  expect(fetcher).not.toHaveBeenCalled();
});

it("rejects assignments from outside the current user's enrolled courses", async () => {
  const { signIn } = setup();
  const request = await signIn("A");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ userid: 111 }))
      .mockResolvedValueOnce(Response.json([{ id: 11 }]))
      .mockResolvedValueOnce(
        Response.json({ courses: [{ id: 11, assignments: [{ course: 22 }] }] }),
      ),
  );
  await expect(getOwnAssignments(request)).rejects.toThrow(MoodleDataError);
});

it("does not expose the token when Moodle reflects it in an error", async () => {
  const { signIn } = setup();
  const request = await signIn("A");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(
      Response.json({
        exception: "moodle_exception",
        errorcode: "invalidtoken",
        message: tokenA,
      }),
    ),
  );
  await expect(getOwnCourses(request)).rejects.toMatchObject({
    errorcode: "invalidtoken",
    message: "Moodle returned an error or an invalid response",
  });
});

it("rejects silently missing course data without Moodle warnings", async () => {
  const { signIn } = setup();
  const request = await signIn("A");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ userid: 111 }))
      .mockResolvedValueOnce(Response.json([{ id: 11 }]))
      .mockResolvedValueOnce(Response.json({ courses: [], warnings: [] })),
  );
  await expect(getOwnAssignments(request)).rejects.toThrow(MoodleDataError);
});
