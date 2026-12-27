import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { qaActionHosts } from "../qa-action-origins";
import {
  createTestMoodleAccess,
  getTestMoodleAccess,
  isTestMoodleConfigured,
} from "../app/.server/test-moodle-access";

const origin = "https://nora.qdip.ai";
const tokenA = "test-token-for-student-A-0001";
const tokenB = "test-token-for-student-B-0002";
const secret = "test-only-signing-secret-not-for-deploy";
const invite = "a".repeat(43);
const inviteHash = createHash("sha256").update(invite).digest("hex");

function login(value = invite, cookie?: string) {
  return new Request(origin + "/test/login", {
    method: "POST",
    headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
    body: new URLSearchParams({ invite: value }),
  });
}

function post(body: Record<string, string>, cookie?: string, from = origin) {
  return new Request(origin + "/test/courses", {
    method: "POST",
    headers: { Origin: from, ...(cookie ? { Cookie: cookie } : {}) },
    body: new URLSearchParams(body),
  });
}

function get(cookie?: string) {
  return new Request(origin + "/test/courses", {
    headers: cookie ? { Cookie: cookie } : {},
  });
}

function setup(configuredToken = tokenA, extraCourse = false) {
  let time = 1_000_000;
  let revoked = false;
  let assignmentResponse: unknown = {
    courses: [
      {
        id: 1,
        assignments: [
          { id: 15, course: 1, name: "Lab", duedate: 1797336000, intro: "Private HTML" },
          { id: 16, course: 1, name: "Reading", duedate: 0 },
        ],
      },
    ],
    warnings: [],
  };
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe("https://e-test.lnu.edu.ua/webservice/rest/server.php");
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("error");
    const params = init?.body;
    if (!(params instanceof URLSearchParams)) throw new Error("Missing POST body");
    const token = params.get("wstoken");
    if (revoked || (token !== tokenA && token !== tokenB)) {
      return Response.json({ exception: "invalid", errorcode: "invalidtoken" });
    }
    const id = token === tokenA ? 1 : 2;
    if (params.get("wsfunction") === "core_webservice_get_site_info") {
      return Response.json({ userid: id, token });
    }
    if (params.get("wsfunction") === "mod_assign_get_assignments") {
      expect(params.getAll("courseids[0]")).toEqual([String(id)]);
      expect(params.get("courseids[1]")).toBe(extraCourse ? "3" : null);
      expect(params.has("userid")).toBe(false);
      return Response.json(assignmentResponse);
    }
    expect(params.get("wsfunction")).toBe("core_enrol_get_users_courses");
    expect(params.get("userid")).toBe(String(id));
    return Response.json([
      { id, fullname: "Course " + id, private: token },
      ...(extraCourse ? [{ id: 3, fullname: "Course 3" }] : []),
    ]);
  });
  const access = createTestMoodleAccess({
    secret,
    secure: true,
    token: configuredToken,
    inviteHash,
    inviteExpiresAt: time + 60 * 60 * 1000,
    now: () => time,
    fetcher,
  });
  return {
    access,
    fetcher,
    setAssignments: (response: unknown) => (assignmentResponse = response),
    expire: () => (time += 15 * 60 * 1000),
    revoke: () => (revoked = true),
  };
}

describe("isolated test Moodle session", () => {
  it("allows only the exact preview hostname in its Railway environment", () => {
    const preview = "thriving-radiance-pr-55.up.railway.app";
    for (const environment of [undefined, "production", "pr-56", "pr-57"]) {
      expect(qaActionHosts(environment)).not.toContain(preview);
    }
    expect(qaActionHosts("pr-55")).toEqual([...qaActionHosts("production"), preview]);
    expect(qaActionHosts("pr-56")).toEqual([
      ...qaActionHosts("production"),
      "thriving-radiance-pr-56.up.railway.app",
    ]);
  });

  it("allows the PR 59 preview hostname only in pr-59", () => {
    const preview = "thriving-radiance-pr-59.up.railway.app";
    expect(qaActionHosts("pr-59")).toEqual([...qaActionHosts("production"), preview]);
    expect(qaActionHosts("pr-57")).not.toContain(preview);
    expect(qaActionHosts("production")).not.toContain(preview);
  });

  it("allows the PR 57 preview hostname only in pr-57", () => {
    const preview = "thriving-radiance-pr-57.up.railway.app";
    expect(qaActionHosts("pr-57")).toEqual([...qaActionHosts("production"), preview]);
    expect(qaActionHosts("pr-56")).not.toContain(preview);
    expect(qaActionHosts("production")).not.toContain(preview);
  });

  it("loads only assignments for an enrolled course and normalizes deadlines", async () => {
    const { access, fetcher } = setup();
    await expect(access.loadCourse(get(), "1")).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();
    const session = await access.login(login());
    const request = get(session.cookie);
    await expect(access.loadCourse(request, "2")).rejects.toMatchObject({ status: 404 });
    expect(fetcher.mock.calls).toHaveLength(3);
    const result = await access.loadCourse(request, "1");
    expect(result.assignments).toEqual([
      {
        courseId: "1",
        assignmentId: "15",
        title: "Lab",
        dueAtUtc: "2026-12-15T12:00:00.000Z",
        sourceUrl: null,
        submissionState: "unknown",
      },
      expect.objectContaining({ title: "Reading", dueAtUtc: null }),
    ]);
    expect(JSON.stringify(result)).not.toContain("Private HTML");
  });

  it("reports Moodle warnings without displaying raw details, and rejects a mismatched course", async () => {
    const { access, setAssignments } = setup();
    const session = await access.login(login());
    const request = get(session.cookie);
    setAssignments({ courses: [], warnings: [{ message: "upstream details" }] });
    await expect(access.loadCourse(request, "1")).resolves.toMatchObject({
      assignments: [],
      partial: true,
    });
    setAssignments({ courses: [{ id: 2, assignments: [] }], warnings: [] });
    await expect(access.loadCourse(request, "1")).rejects.toMatchObject({ status: 502 });
  });

  it("batches enrolled courses and rejects assignments from an unrequested course", async () => {
    const { access, fetcher, setAssignments } = setup(tokenA, true);
    await expect(access.loadOverview(get())).rejects.toMatchObject({ status: 401 });
    await expect(access.loadDiDataset(get())).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();
    const session = await access.login(login());
    const request = get(session.cookie);
    setAssignments({
      courses: [
        { id: 3, assignments: [{ id: 15, course: 3, name: "Lab &amp; workshop", duedate: 0 }] },
      ],
      warnings: [{ message: "Course 1 unavailable" }],
    });
    await expect(access.loadOverview(request)).resolves.toMatchObject({
      assignments: [{ title: "Lab & workshop", courseId: "3" }],
      partial: true,
    });
    const dataset = await access.loadDiDataset(request);
    expect(dataset.omittedCount).toBe(1);
    expect(dataset.assignments).toHaveLength(1);
    expect(JSON.stringify(dataset)).not.toContain("Course 1 unavailable");
    setAssignments({ courses: [{ id: 2, assignments: [] }], warnings: [] });
    await expect(access.loadDiDataset(request)).rejects.toMatchObject({ status: 502 });
  });

  it("authenticates QA visitors and uses only the configured Moodle token", async () => {
    const { access } = setup();
    const a = await access.login(login());
    const b = await access.login(login());
    expect(a.location).toBe("/test/courses");
    expect(a.cookie).toContain("__nora_test_session=");
    expect(a.grantCookie).toContain("__nora_test_grant=");
    expect(a.grantCookie).toContain("HttpOnly");
    expect(a.grantCookie).toContain("Secure");
    expect(a.grantCookie).not.toContain(invite);
    expect(a.cookie).toContain("HttpOnly");
    expect(a.cookie).toContain("Secure");
    expect(a.cookie).toContain("SameSite=Strict");
    for (const value of [tokenA, invite]) {
      expect(a.cookie).not.toContain(value);
    }
    expect(b.cookie).not.toBe(a.cookie);
    expect(await access.hasSession(get(a.cookie))).toBe(true);
    expect(await access.hasGrant(get(a.grantCookie!))).toBe(true);
    expect(await access.hasGrant(get())).toBe(false);
    expect(await access.hasSession(get())).toBe(false);
    expect(await access.load(get(a.cookie))).toEqual([{ id: 1, title: "Course 1" }]);
    expect(await access.load(get(b.cookie))).toEqual([{ id: 1, title: "Course 1" }]);
    const other = setup(tokenB).access;
    await expect(other.load(get(a.cookie))).rejects.toMatchObject({ status: 401 });
    const otherSession = await other.login(login());
    expect(await other.load(get(otherSession.cookie))).toEqual([{ id: 2, title: "Course 2" }]);
  });

  it("rejects anonymous, wrong credentials and forged sessions before Moodle calls", async () => {
    const { access, fetcher } = setup();
    await expect(access.login(login(""))).rejects.toMatchObject({ status: 401 });
    await expect(access.login(login("b".repeat(43)))).rejects.toMatchObject({
      status: 401,
    });
    await expect(access.load(get())).rejects.toMatchObject({ status: 401 });
    await expect(access.load(get("__nora_test_session=forged"))).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      access.post(post({ intent: "logout" }, undefined, "https://evil.example")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(access.post(post({ intent: "login", token: tokenB }))).rejects.toMatchObject({
      status: 400,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("expires, revokes and logs out without creating a regular student session", async () => {
    const { access, expire, revoke } = setup();
    await expect(setup("invalid-token").access.login(login())).rejects.toMatchObject({
      status: 401,
    });
    const first = await access.login(login());
    await access.post(post({ intent: "logout" }, first.cookie));
    expect(await access.hasSession(get(first.cookie))).toBe(false);
    expect(await access.hasGrant(get(first.grantCookie!))).toBe(true);
    await expect(access.load(get(first.cookie))).rejects.toMatchObject({ status: 401 });
    const second = await access.login(login());
    expire();
    await expect(access.load(get(second.cookie))).rejects.toMatchObject({ status: 401 });
    const third = await access.login(login());
    revoke();
    await expect(access.load(get(third.cookie))).rejects.toMatchObject({ status: 401 });
  });

  it("limits invalid credential attempts without calling Moodle", async () => {
    const { access, fetcher } = setup();
    for (let i = 0; i < 30; i++) {
      await expect(access.login(login("b".repeat(43)))).rejects.toMatchObject({
        status: 401,
      });
    }
    await expect(access.login(login())).rejects.toMatchObject({ status: 429 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects malformed, oversized and unsupported requests", async () => {
    const { access, fetcher } = setup();
    await expect(
      access.post(post({ intent: "logout", extra: "a".repeat(3000) })),
    ).rejects.toMatchObject({ status: 413 });
    await expect(access.post(get())).rejects.toMatchObject({ status: 405 });
    await expect(
      access.post(
        new Request(origin + "/test/courses", {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "application/json" },
          body: "{}",
        }),
      ),
    ).rejects.toMatchObject({ status: 415 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("never exposes upstream error content", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ exception: "error", message: tokenA }));
    const access = createTestMoodleAccess({
      secret,
      secure: true,
      token: tokenA,
      inviteHash,
      inviteExpiresAt: Date.now() + 60_000,
      fetcher,
    });
    await expect(access.login(login())).rejects.toMatchObject({
      status: 502,
      message: "Test Moodle access failed",
    });
  });
});

afterEach(() => vi.unstubAllEnvs());

it("requires a configured unexpired invitation and server Moodle token", () => {
  vi.stubEnv("MOODLE_TOKEN", tokenA);
  vi.stubEnv("NORA_QA_INVITE", "");
  expect(isTestMoodleConfigured()).toBe(false);
  expect(() => getTestMoodleAccess()).toThrow("Test Moodle access failed");
  vi.stubEnv("NORA_QA_INVITE", inviteHash + ":" + (Date.now() - 1));
  expect(isTestMoodleConfigured()).toBe(false);
  vi.stubEnv("NORA_QA_INVITE", inviteHash + ":" + (Date.now() + 60_000));
  expect(isTestMoodleConfigured()).toBe(true);
});

it("rejects expired invitations before Moodle access", async () => {
  const fetcher = vi.fn<typeof fetch>();
  const access = createTestMoodleAccess({
    secret,
    secure: true,
    token: tokenA,
    inviteHash,
    inviteExpiresAt: 999,
    now: () => 1000,
    fetcher,
  });
  await expect(access.login(login())).rejects.toMatchObject({ status: 401 });
  expect(fetcher).not.toHaveBeenCalled();
});

it("permits one-click reentry only for a previously enrolled browser, even after session expiry", async () => {
  const { access, expire, fetcher } = setup();
  const attempt = (cookie?: string) =>
    new Request(origin + "/", {
      method: "POST",
      headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
      body: new URLSearchParams({ intent: "login" }),
    });
  await expect(access.login(attempt())).rejects.toMatchObject({ status: 401 });
  await expect(access.login(attempt("__nora_test_grant=forged"))).rejects.toMatchObject({
    status: 401,
  });
  expect(fetcher).not.toHaveBeenCalled();
  const initial = await access.login(login());
  if (!initial.grantCookie) throw new Error("Missing QA grant");
  expire();
  await expect(access.load(get(initial.cookie))).rejects.toMatchObject({ status: 401 });
  const next = await access.login(attempt(initial.grantCookie));
  expect(next.grantCookie).toBeNull();
  expect(await access.load(get(next.cookie))).toEqual([{ id: 1, title: "Course 1" }]);
  expire();
  expire();
  expire();
  await expect(access.login(attempt(initial.grantCookie))).rejects.toMatchObject({ status: 401 });
});
