import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTestMoodleAccess,
  getTestMoodleAccess,
  isTestMoodleConfigured,
} from "../app/.server/test-moodle-access";

const origin = "https://nora.qdip.ai";
const tokenA = "test-token-for-student-A-0001";
const tokenB = "test-token-for-student-B-0002";
const secret = "test-only-signing-secret-not-for-deploy";

function request(body: Record<string, string>, cookie?: string, from = origin) {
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

function setup(configuredToken = tokenA) {
  let time = 1_000_000;
  let revoked = false;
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
    expect(params.get("wsfunction")).toBe("core_enrol_get_users_courses");
    expect(params.get("userid")).toBe(String(id));
    return Response.json([{ id, fullname: "Course " + id, private: token }]);
  });
  const access = createTestMoodleAccess({
    secret,
    secure: true,
    token: configuredToken,
    now: () => time,
    fetcher,
  });
  return {
    access,
    fetcher,
    expire: () => (time += 15 * 60 * 1000),
    revoke: () => (revoked = true),
  };
}

describe("isolated test Moodle session", () => {
  it("uses only the configured token, isolates sessions and returns own courses", async () => {
    const { access } = setup();
    const a = await access.post(request({ intent: "login" }));
    const b = await access.post(request({ intent: "login" }));
    expect(a.location).toBe("/test/courses");
    expect(a.cookie).toContain("__nora_test_session=");
    expect(a.cookie).toContain("HttpOnly");
    expect(a.cookie).toContain("Secure");
    expect(a.cookie).toContain("SameSite=Strict");
    expect(a.cookie).not.toContain(tokenA);
    expect(b.cookie).not.toBe(a.cookie);
    expect(await access.load(get(a.cookie))).toEqual([{ id: 1, title: "Course 1" }]);
    expect(await access.load(get(b.cookie))).toEqual([{ id: 1, title: "Course 1" }]);
    const other = setup(tokenB).access;
    await expect(other.load(get(a.cookie))).rejects.toMatchObject({ status: 401 });
    const otherSession = await other.post(request({ intent: "login" }));
    expect(await other.load(get(otherSession.cookie))).toEqual([{ id: 2, title: "Course 2" }]);
  });

  it("rejects missing and forged sessions and cross-origin login before Moodle calls", async () => {
    const { access, fetcher } = setup();
    await expect(access.load(get())).rejects.toMatchObject({ status: 401 });
    await expect(access.load(get("__nora_test_session=forged"))).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      access.post(request({ intent: "login" }, undefined, "https://evil.example")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(access.post(request({ intent: "login", userid: "2" }))).rejects.toMatchObject({
      status: 400,
    });
    await expect(access.post(request({ intent: "login", token: tokenB }))).rejects.toMatchObject({
      status: 400,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects invalid tokens, expires and revokes sessions, and supports logout", async () => {
    const { access, expire, revoke } = setup();
    await expect(
      setup("invalid-token-000000000").access.post(request({ intent: "login" })),
    ).rejects.toMatchObject({ status: 401 });
    const first = await access.post(request({ intent: "login" }));
    await access.post(request({ intent: "logout" }, first.cookie));
    await expect(access.load(get(first.cookie))).rejects.toMatchObject({ status: 401 });
    const second = await access.post(request({ intent: "login" }));
    expire();
    await expect(access.load(get(second.cookie))).rejects.toMatchObject({ status: 401 });
    const third = await access.post(request({ intent: "login" }));
    revoke();
    await expect(access.load(get(third.cookie))).rejects.toMatchObject({ status: 401 });
  });

  it("rejects malformed, oversized and unsupported requests", async () => {
    const { access, fetcher } = setup();
    await expect(
      access.post(request({ intent: "login", token: "a".repeat(3000) })),
    ).rejects.toMatchObject({
      status: 413,
    });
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

  it("never exposes upstream error content or invalid data", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ exception: "error", message: tokenA }));
    const access = createTestMoodleAccess({ secret, secure: true, token: tokenA, fetcher });
    await expect(access.post(request({ intent: "login" }))).rejects.toMatchObject({
      status: 502,
      message: "Test Moodle access failed",
    });
  });
});

afterEach(() => vi.unstubAllEnvs());

it("fails closed unless both private QA access and the server secret are configured", () => {
  vi.stubEnv("NORA_QA_PRIVATE_ACCESS", "0");
  vi.stubEnv("MOODLE_TOKEN", tokenA);
  expect(isTestMoodleConfigured()).toBe(false);
  expect(() => getTestMoodleAccess()).toThrow("Test Moodle access failed");
  vi.stubEnv("NORA_QA_PRIVATE_ACCESS", "1");
  vi.stubEnv("MOODLE_TOKEN", "");
  expect(isTestMoodleConfigured()).toBe(false);
  expect(() => getTestMoodleAccess()).toThrow("Test Moodle access failed");
  vi.stubEnv("MOODLE_TOKEN", tokenA);
  expect(isTestMoodleConfigured()).toBe(true);
});
