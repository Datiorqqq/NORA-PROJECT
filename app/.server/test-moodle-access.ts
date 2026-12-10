import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createCookie } from "react-router";
import { getRequiredServerEnv } from "./env";

const ENDPOINT = "https://e-test.lnu.edu.ua/webservice/rest/server.php";
const ORIGINS = ["https://nora.qdip.ai", "https://nora-web-qa.up.railway.app"];
const SESSION_MS = 15 * 60 * 1000;
const MAX_SESSIONS = 128;
const MAX_REQUESTS = 8;

export const testPrivateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

export type TestCourse = { id: number; title: string };
type Session = { userId: number; expiresAt: number };
export class TestAccessError extends Error {
  constructor(public status: 400 | 401 | 403 | 405 | 413 | 415 | 429 | 502 | 503) {
    super("Test Moodle access failed");
  }
}

export class TestLoginRequired extends TestAccessError {
  constructor() {
    super(401);
  }
}

async function boundedText(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let result = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return result + decoder.decode();
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new TestAccessError(413);
      }
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

async function moodle(
  token: string,
  operation: "core_webservice_get_site_info" | "core_enrol_get_users_courses",
  fetcher: typeof fetch,
  userId?: number,
): Promise<unknown> {
  const body = new URLSearchParams({
    wstoken: token,
    wsfunction: operation,
    moodlewsrestformat: "json",
  });
  if (userId !== undefined) body.set("userid", String(userId));
  try {
    const response = await fetcher(ENDPOINT, {
      method: "POST",
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (response.status === 401 || response.status === 403) throw new TestAccessError(401);
    if (!response.ok) throw new TestAccessError(502);
    const value: unknown = JSON.parse(await boundedText(response.body, 2 * 1024 * 1024));
    if (isRecord(value) && ("exception" in value || "errorcode" in value)) {
      if (value.errorcode === "invalidtoken" || value.errorcode === "accessexception") {
        throw new TestAccessError(401);
      }
      throw new TestAccessError(502);
    }
    return value;
  } catch (error) {
    if (error instanceof TestAccessError && error.status !== 413) throw error;
    throw new TestAccessError(502);
  }
}

async function identity(token: string, fetcher: typeof fetch) {
  const value = await moodle(token, "core_webservice_get_site_info", fetcher);
  if (!isRecord(value) || !positiveId(value.userid)) throw new TestAccessError(502);
  return value.userid;
}

async function ownCourses(token: string, userId: number, fetcher: typeof fetch) {
  const value = await moodle(token, "core_enrol_get_users_courses", fetcher, userId);
  if (!Array.isArray(value) || value.length > 500) throw new TestAccessError(502);
  const seen = new Set<number>();
  const courses: TestCourse[] = [];
  for (const row of value) {
    if (
      !isRecord(row) ||
      !positiveId(row.id) ||
      seen.has(row.id) ||
      typeof row.fullname !== "string" ||
      !row.fullname.trim() ||
      row.fullname.length > 1000
    ) {
      throw new TestAccessError(502);
    }
    seen.add(row.id);
    courses.push({ id: row.id, title: row.fullname });
  }
  return courses;
}

export function createTestMoodleAccess({
  secret,
  secure,
  token,
  loginName,
  password,
  now = Date.now,
  fetcher = fetch,
}: {
  secret: string;
  secure: boolean;
  token: string;
  loginName: string;
  password: string;
  now?: () => number;
  fetcher?: typeof fetch;
}) {
  const sessions = new Map<string, Session>();
  const cookie = createCookie("__nora_test_session", {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/test",
    maxAge: SESSION_MS / 1000,
    secrets: [secret],
  });
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const expected = digest(Buffer.from(loginName + ":" + password, "utf8").toString("base64"));
  let activeRequests = 0;
  let windowStart = 0;
  let loginAttempts = 0;

  function prune() {
    for (const [id, session] of sessions) {
      if (session.expiresAt <= now()) sessions.delete(id);
    }
  }

  async function sessionId(request: Request) {
    try {
      const value: unknown = await cookie.parse(request.headers.get("Cookie"));
      return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
    } catch {
      return null;
    }
  }

  function requirePost(request: Request) {
    if (request.method !== "POST") throw new TestAccessError(405);
    const origin = request.headers.get("Origin");
    if (
      !origin ||
      (!ORIGINS.includes(origin) && origin !== new URL(request.url).origin)
    ) {
      throw new TestAccessError(403);
    }
  }

  async function limited<T>(operation: () => Promise<T>): Promise<T> {
    if (activeRequests >= MAX_REQUESTS) throw new TestAccessError(429);
    activeRequests++;
    try {
      return await operation();
    } finally {
      activeRequests--;
    }
  }

  async function post(request: Request) {
    requirePost(request);
    if (
      request.headers.get("Content-Type")?.split(";")[0] !== "application/x-www-form-urlencoded"
    ) {
      throw new TestAccessError(415);
    }
    const form = new URLSearchParams(await boundedText(request.body, 2048));
    prune();
    const previous = await sessionId(request);
    if (form.size === 1 && form.get("intent") === "logout") {
      if (previous) sessions.delete(previous);
      return { location: "/", cookie: await cookie.serialize("", { maxAge: 0 }) };
    }
    throw new TestAccessError(400);
  }

  async function login(request: Request) {
    if (request.method !== "GET") throw new TestAccessError(405);
    if (request.headers.get("Sec-Fetch-Site") === "cross-site") {
      throw new TestAccessError(403);
    }
    const authorization = request.headers.get("Authorization");
    if (!authorization) throw new TestLoginRequired();
    if (now() - windowStart >= 60_000) {
      windowStart = now();
      loginAttempts = 0;
    }
    if (++loginAttempts > 30) throw new TestAccessError(429);
    const match = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(authorization);
    if (authorization.length > 4096 || !match || !timingSafeEqual(expected, digest(match[1]))) {
      throw new TestLoginRequired();
    }
    const previous = await sessionId(request);
    return limited(async () => {
      const userId = await identity(token, fetcher);
      const id = randomBytes(32).toString("base64url");
      const serialized = await cookie.serialize(id);
      prune();
      if (previous) sessions.delete(previous);
      if (sessions.size >= MAX_SESSIONS) throw new TestAccessError(429);
      sessions.set(id, { userId, expiresAt: now() + SESSION_MS });
      return { location: "/test/courses", cookie: serialized };
    });
  }

  async function load(request: Request): Promise<TestCourse[]> {
    prune();
    const id = await sessionId(request);
    const session = id ? sessions.get(id) : undefined;
    if (!id || !session) throw new TestAccessError(401);
    try {
      return await limited(async () => {
        if ((await identity(token, fetcher)) !== session.userId) {
          throw new TestAccessError(401);
        }
        const courses = await ownCourses(token, session.userId, fetcher);
        if (sessions.get(id) !== session || session.expiresAt <= now()) {
          throw new TestAccessError(401);
        }
        return courses;
      });
    } catch (error) {
      if (error instanceof TestAccessError && error.status === 401) sessions.delete(id);
      throw error;
    }
  }

  return { login, post, load };
}

// The browser authenticates the QA visitor separately; the Moodle token never leaves the server.
export function isTestMoodleConfigured() {
  const token = process.env.MOODLE_TOKEN?.trim();
  const login = process.env.MOODLE_TEST_LOGIN?.trim();
  const password = process.env.MOODLE_TEST_PASSWORD;
  return !!token && token.length <= 1024 && !!login && !login.includes(":") && !!password;
}

let runtime: ReturnType<typeof createTestMoodleAccess> | undefined;
export function getTestMoodleAccess() {
  if (!isTestMoodleConfigured()) throw new TestAccessError(503);
  const token = process.env.MOODLE_TOKEN?.trim();
  const loginName = process.env.MOODLE_TEST_LOGIN?.trim();
  const password = process.env.MOODLE_TEST_PASSWORD;
  if (!token || !loginName || !password) throw new TestAccessError(503);
  runtime ??= createTestMoodleAccess({
    token,
    loginName,
    password,
    secret: getRequiredServerEnv("SESSION_SECRET"),
    secure: process.env.NODE_ENV === "production",
  });
  return runtime;
}
