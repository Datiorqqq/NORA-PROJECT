import { expect, it, vi } from "vitest";
import { createStudentAuth, type MoodleAuthProvider } from "../app/.server/auth/student-auth";
import { getOwnAssignments, getOwnCourses } from "../app/.server/moodle/connector";
import { callMoodle } from "../app/.server/moodle/moodleClient";
import * as sessions from "../app/.server/session";

it.skipIf(process.env.NORA_MOODLE_LIVE !== "1")(
  "reads one approved test account through a server session",
  async () => {
    const token = process.env.MOODLE_TOKEN?.trim();
    if (!token) throw new Error("Test Moodle token is missing");
    const nora = "https://nora.example.test";
    const moodle = "https://e-test.lnu.edu.ua";
    vi.stubEnv("MOODLE_BASE_URL", moodle);

    async function ownId() {
      const { userid } = await callMoodle<{ userid: number }>(
        token!,
        "core_webservice_get_site_info",
      );
      return String(userid);
    }

    // The session comes from a local test provider. Moodle data calls are live.
    const provider: MoodleAuthProvider = {
      authorizationOrigin: moodle,
      async start({ state }) {
        return `${moodle}/authorize?state=${state}`;
      },
      async complete() {
        return { studentId: await ownId(), moodleToken: token, expiresAt: Date.now() + 60_000 };
      },
      async verify() {
        return { status: "valid", studentId: await ownId() };
      },
    };
    const auth = createStudentAuth({
      provider,
      origin: nora,
      secure: true,
      secret: "s".repeat(32),
    });
    const session = vi
      .spyOn(sessions, "requireStudentSession")
      .mockImplementation(auth.requireStudentSession);
    try {
      const login = await auth.login(
        new Request(nora + "/auth/login", { method: "POST", headers: { Origin: nora } }),
      );
      const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
      const callback = await auth.callback(
        new Request(nora + "/auth/callback?" + new URLSearchParams({ state, code: "pilot" }), {
          headers: { Cookie: login.headers.getSetCookie()[0].split(";")[0] },
        }),
      );
      const request = new Request(nora + "/deadlines", {
        headers: { Cookie: callback.headers.getSetCookie()[0].split(";")[0] },
      });
      const courses = await getOwnCourses(request);
      const { assignments, omitted } = await getOwnAssignments(request);
      expect(courses.length).toBeGreaterThan(0);
      expect(assignments.some(({ duedate }) => duedate > 0)).toBe(true);
      console.log({
        courses: courses.length,
        deadlines: assignments.filter(({ duedate }) => duedate > 0).length,
        warnings: omitted.count,
      });
    } finally {
      session.mockRestore();
      vi.unstubAllEnvs();
    }
  },
  45_000,
);
