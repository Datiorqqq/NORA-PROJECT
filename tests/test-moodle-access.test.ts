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
const loginName = "qa-fixture-user";
const password = "qa-fixture-password-not-for-deploy";
const authorization = "Basic " + Buffer.from(loginName + ":" + password).toString("base64");

function login(auth = authorization, cookie?: string) {
  return new Request(origin + "/test/login", {
    headers: { Authorization: auth, ...(cookie ? { Cookie: cookie } : {}) },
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
    loginName,
    password,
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
  it("authenticates QA visitors and uses only the configured Moodle token", async () => {
    const { access } = setup();
    const a = await access.login(login());
    const b = await access.login(login());
    expect(a.location).toBe("/test/courses");
    expect(a.cookie).toContain("__nora_test_session=");
    expect(a.cookie).toContain("HttpOnly");
    expect(a.cookie).toContain("Secure");
    expect(a.cookie).toContain("SameSite=Strict");
    for (const value of [tokenA, password, authorization]) {
      expect(a.cookie).not.toContain(value);
    }
    expect(b.cookie).not.toBe(a.cookie);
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
    await expect(access.login(login("Basic d3Jvbmc6d3Jvbmc="))).rejects.toMatchObject({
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
      await expect(access.login(login("Basic d3Jvbmc6d3Jvbmc="))).rejects.toMatchObject({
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
      loginName,
      password,
      fetcher,
    });
    await expect(access.login(login())).rejects.toMatchObject({
      status: 502,
      message: "Test Moodle access failed",
    });
  });
});

afterEach(() => vi.unstubAllEnvs());

it("requires all three existing server variables, independent of the former flag", () => {
  vi.stubEnv("MOODLE_TOKEN", tokenA);
  vi.stubEnv("MOODLE_TEST_LOGIN", loginName);
  vi.stubEnv("MOODLE_TEST_PASSWORD", "");
  vi.stubEnv("NORA_QA_PRIVATE_ACCESS", "1");
  expect(isTestMoodleConfigured()).toBe(false);
  expect(() => getTestMoodleAccess()).toThrow("Test Moodle access failed");
  vi.stubEnv("MOODLE_TEST_PASSWORD", password);
  vi.stubEnv("NORA_QA_PRIVATE_ACCESS", "0");
  expect(isTestMoodleConfigured()).toBe(true);
});
