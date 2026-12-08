import { describe, expect, it, vi } from "vitest";
import { createTestMoodleAccess } from "../app/.server/test-moodle-access";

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

function setup() {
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
  const access = createTestMoodleAccess({ secret, secure: true, now: () => time, fetcher });
  return {
    access,
    fetcher,
    expire: () => (time += 15 * 60 * 1000),
    revoke: () => (revoked = true),
  };
}

describe("isolated test Moodle session", () => {
  it("authenticates both tokens and reads only their own courses without exposing tokens", async () => {
    const { access } = setup();
    const a = await access.post(request({ intent: "login", token: tokenA }));
    const b = await access.post(request({ intent: "login", token: tokenB }));
    expect(a.location).toBe("/test/courses");
    expect(a.cookie).toContain("__nora_test_session=");
    expect(a.cookie).toContain("HttpOnly");
    expect(a.cookie).toContain("Secure");
    expect(a.cookie).toContain("SameSite=Strict");
    expect(a.cookie).not.toContain(tokenA);
    expect(b.cookie).not.toBe(a.cookie);
    expect(await access.load(get(a.cookie))).toEqual([{ id: 1, title: "Course 1" }]);
    expect(await access.load(get(b.cookie))).toEqual([{ id: 2, title: "Course 2" }]);
  });

  it("rejects missing and forged sessions and cross-origin login before Moodle calls", async () => {
    const { access, fetcher } = setup();
    await expect(access.load(get())).rejects.toMatchObject({ status: 401 });
    await expect(access.load(get("__nora_test_session=forged"))).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      access.post(request({ intent: "login", token: tokenA }, undefined, "https://evil.example")),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      access.post(request({ intent: "login", token: tokenA, userid: "2" })),
    ).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects invalid tokens, expires and revokes sessions, and supports logout", async () => {
    const { access, expire, revoke } = setup();
    await expect(
      access.post(request({ intent: "login", token: "invalid-token-000000000" })),
    ).rejects.toMatchObject({ status: 401 });
    const first = await access.post(request({ intent: "login", token: tokenA }));
    await access.post(request({ intent: "logout" }, first.cookie));
    await expect(access.load(get(first.cookie))).rejects.toMatchObject({ status: 401 });
    const second = await access.post(request({ intent: "login", token: tokenA }));
    expire();
    await expect(access.load(get(second.cookie))).rejects.toMatchObject({ status: 401 });
    const third = await access.post(request({ intent: "login", token: tokenA }));
    revoke();
    await expect(access.load(get(third.cookie))).rejects.toMatchObject({ status: 401 });
  });

  it("rejects malformed, oversized and unsupported requests", async () => {
    const { access, fetcher } = setup();
    await expect(access.post(request({ intent: "login", token: "a".repeat(3000) }))).rejects.toMatchObject({
      status: 413,
    });
    await expect(access.post(get())).rejects.toMatchObject({ status: 405 });
    await expect(
      access.post(new Request(origin + "/test/courses", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: "{}",
      })),
    ).rejects.toMatchObject({ status: 415 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("never exposes upstream error content or invalid data", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ exception: "error", message: tokenA }),
    );
    const access = createTestMoodleAccess({ secret, secure: true, fetcher });
    await expect(access.post(request({ intent: "login", token: tokenA }))).rejects.toMatchObject({
      status: 502,
      message: "Test Moodle access failed",
    });
  });
});

it.skipIf(process.env.NORA_MOODLE_LIVE !== "1")(
  "authenticates the issued test token and reads real own courses",
  async () => {
    const token = process.env.MOODLE_TOKEN;
    if (!token) throw new Error("Missing Moodle CI secret");
    const access = createTestMoodleAccess({ secret, secure: true });
    const signedIn = await access.post(request({ intent: "login", token }));
    const courses = await access.load(get(signedIn.cookie));
    expect(signedIn.location).toBe("/test/courses");
    expect(courses.length > 0).toBe(true);
    expect(JSON.stringify(courses).includes(token)).toBe(false);
    expect(signedIn.cookie.includes(token)).toBe(false);
    console.info("Live test Moodle course count:", courses.length);
    await access.post(request({ intent: "logout" }, signedIn.cookie));
    await expect(access.load(get(signedIn.cookie))).rejects.toMatchObject({ status: 401 });
  },
  25000,
);
