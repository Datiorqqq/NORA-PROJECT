import { describe, expect, it, vi } from "vitest";
import { createStudentAuth } from "../app/.server/auth/student-auth";
import type { LoginFlow, MoodleAuthProvider } from "../app/.server/auth/student-auth";
import { action as loginRoute } from "../app/routes/auth-login";
import { loader as callbackRoute } from "../app/routes/auth-callback";

const origin = "https://nora.example.test";
const issuer = "https://moodle.example.test";
const secret = "s".repeat(32);
const startTime = 1_800_000_000_000;
const request = (path: string, method: string, cookie = "", requestOrigin = origin) =>
  new Request(origin + path, { method, headers: { Cookie: cookie, Origin: requestOrigin } });
const cookies = (response: Response) => response.headers.getSetCookie().map((c) => c.split(";")[0]);

function fixture() {
  let time = startTime;
  const valid = new Set(["A", "B"]);
  const flows = new Map<string, LoginFlow>();
  const provider: MoodleAuthProvider = {
    authorizationOrigin: issuer,
    start: vi.fn(async (flow) => {
      flows.set(flow.state, flow);
      return issuer + "/authorize?state=" + flow.state;
    }),
    complete: vi.fn(async (query, flow) => {
      if (flows.get(flow.state) !== flow) throw new Error("Unbound flow");
      const studentId = query.get("code") ?? "";
      return { studentId, moodleToken: "private-token-" + studentId, expiresAt: time + 60_000 };
    }),
    verify: vi.fn(async (credential) =>
      valid.has(credential.studentId) &&
      credential.moodleToken === "private-token-" + credential.studentId
        ? { status: "valid" as const, studentId: credential.studentId }
        : { status: "unauthorized" as const },
    ),
  };
  const auth = createStudentAuth({ provider, origin, secret, secure: true, now: () => time });
  async function begin() {
    const response = await auth.login(request("/auth/login", "POST"));
    const state = new URL(response.headers.get("Location")!).searchParams.get("state");
    return { response, state, cookie: cookies(response)[0] };
  }
  async function finish(flow: Awaited<ReturnType<typeof begin>>, student = "A") {
    return auth.callback(
      request("/auth/callback?state=" + flow.state + "&code=" + student, "GET", flow.cookie),
    );
  }
  return { auth, provider, valid, begin, finish, advance: (ms: number) => (time += ms) };
}

describe("student session boundary (fixture provider, not university SSO)", () => {
  it("binds two sessions to distinct verified credentials without sending tokens to the browser", async () => {
    const f = fixture();
    const a = await f.begin();
    const b = await f.begin();
    const ra = await f.finish(a, "A");
    const rb = await f.finish(b, "B");
    expect(a.response.headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(a.response.headers.get("Set-Cookie")).toContain("Secure");
    expect(a.response.headers.get("Set-Cookie")).toContain("SameSite=Lax");
    expect(ra.headers.get("Cache-Control")).toBe("private, no-store");
    expect(JSON.stringify([...ra.headers])).not.toContain("private-token");
    expect(await ra.text()).toBe("");
    expect(await f.auth.requireStudentSession(request("/", "GET", cookies(ra)[0]))).toMatchObject({
      studentId: "A",
      moodleToken: "private-token-A",
    });
    expect(await f.auth.requireStudentSession(request("/", "GET", cookies(rb)[0]))).toMatchObject({
      studentId: "B",
      moodleToken: "private-token-B",
    });
    expect(cookies(ra)[0]).not.toBe(cookies(rb)[0]);
  });

  it("rejects state mismatch, different browser, duplicate state and replay before exchange", async () => {
    const f = fixture();
    const a = await f.begin();
    const b = await f.begin();
    await expect(f.finish({ ...a, cookie: b.cookie })).rejects.toMatchObject({ status: 400 });
    await expect(f.finish({ ...a, state: "bad" })).rejects.toMatchObject({ status: 400 });
    await expect(
      f.auth.callback(request("/auth/callback?state=" + a.state + "&state=bad", "GET", a.cookie)),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.provider.complete).not.toHaveBeenCalled();
    await f.finish(a);
    await expect(f.finish(a)).rejects.toMatchObject({ status: 400 });
    expect(f.provider.complete).toHaveBeenCalledTimes(1);
  });

  it("rejects expired state and expired credentials on the server", async () => {
    const f = fixture();
    const a = await f.begin();
    f.advance(5 * 60_000);
    await expect(f.finish(a)).rejects.toMatchObject({ status: 400 });
    const b = await f.finish(await f.begin());
    f.advance(60_000);
    await expect(
      f.auth.requireStudentSession(request("/", "GET", cookies(b)[0])),
    ).rejects.toMatchObject({
      status: 401,
    });
  });

  it("rejects revoked or mismatched identity and denies provider permission failures", async () => {
    const f = fixture();
    const a = await f.finish(await f.begin());
    const b = await f.finish(await f.begin(), "B");
    f.valid.delete("A");
    await expect(
      f.auth.requireStudentSession(request("/", "GET", cookies(a)[0])),
    ).rejects.toMatchObject({
      status: 401,
    });
    vi.mocked(f.provider.verify).mockResolvedValueOnce({ status: "forbidden" });
    await expect(
      f.auth.requireStudentSession(request("/", "GET", cookies(b)[0])),
    ).rejects.toMatchObject({
      status: 403,
    });
    vi.mocked(f.provider.verify).mockResolvedValueOnce({ status: "valid", studentId: "B" });
    await expect(f.finish(await f.begin(), "A")).rejects.toMatchObject({ status: 401 });
  });

  it("rejects cross-origin login/logout and invalidates a copied cookie on logout", async () => {
    const f = fixture();
    await expect(f.auth.login(request("/auth/login", "POST", "", issuer))).rejects.toMatchObject({
      status: 403,
    });
    const a = await f.finish(await f.begin());
    const cookie = cookies(a)[0];
    await expect(
      f.auth.logout(request("/auth/logout", "POST", cookie, issuer)),
    ).rejects.toMatchObject({
      status: 403,
    });
    const response = await f.auth.logout(request("/auth/logout", "POST", cookie));
    expect(response.status).toBe(204);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Set-Cookie")).toContain("Max-Age=0");
    await expect(f.auth.requireStudentSession(request("/", "GET", cookie))).rejects.toMatchObject({
      status: 401,
    });
  });

  it("fails closed when the provider is unavailable and rejects forged or legacy cookies", async () => {
    const f = fixture();
    const a = await f.finish(await f.begin());
    vi.mocked(f.provider.verify).mockResolvedValueOnce({ status: "unavailable" });
    await expect(
      f.auth.requireStudentSession(request("/", "GET", cookies(a)[0])),
    ).rejects.toMatchObject({
      status: 503,
    });
    await expect(
      f.auth.requireStudentSession(request("/", "GET", "__nora_session=bad")),
    ).rejects.toMatchObject({
      status: 401,
    });
    const disabled = createStudentAuth({ provider: null, origin, secret, secure: true });
    await expect(disabled.login(request("/auth/login", "POST"))).rejects.toMatchObject({
      status: 503,
    });
    await expect(disabled.callback(request("/auth/callback", "GET"))).rejects.toMatchObject({
      status: 503,
    });
  });

  it("cancels a callback exchange when its browser logs out concurrently", async () => {
    const f = fixture();
    const flow = await f.begin();
    let release = () => {};
    let notifyStarted = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    vi.mocked(f.provider.complete).mockImplementationOnce(async () => {
      notifyStarted();
      await gate;
      return { studentId: "A", moodleToken: "private-token-A", expiresAt: startTime + 60_000 };
    });
    const callback = f.finish(flow);
    const rejected = expect(callback).rejects.toMatchObject({ status: 401 });
    await started;
    await f.auth.logout(request("/auth/logout", "POST", flow.cookie));
    release();
    await rejected;
  });

  it("real route handlers remain disabled without an approved provider", async () => {
    vi.stubEnv("SESSION_SECRET", secret);
    vi.stubEnv("NORA_PUBLIC_ORIGIN", origin);
    try {
      const login = await loginRoute({ request: request("/auth/login", "POST") });
      const callback = await callbackRoute({ request: request("/auth/callback", "GET") });
      for (const response of [login, callback]) {
        expect(response.status).toBe(503);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(response.headers.get("Set-Cookie")).toBeNull();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
