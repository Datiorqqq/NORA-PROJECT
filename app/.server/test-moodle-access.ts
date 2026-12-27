import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createCookie } from "react-router";
import { qaActionHosts } from "../../qa-action-origins";
import type { DiAssignment } from "./di/types";
import { getRequiredServerEnv } from "./env";

export const TEST_MOODLE_ORIGIN = "https://e-test.lnu.edu.ua";
const ENDPOINT = TEST_MOODLE_ORIGIN + "/webservice/rest/server.php";
const ORIGINS = qaActionHosts(process.env.RAILWAY_ENVIRONMENT_NAME).map(
  (host) => `https://${host}`,
);
const SESSION_MS = 15 * 60 * 1000;
const MAX_SESSIONS = 128;
const MAX_REQUESTS = 8;

export const testPrivateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "same-origin",
};

export type TestCourse = { id: number; title: string };
type Session = { userId: number; expiresAt: number };
export class TestAccessError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 405 | 413 | 415 | 429 | 502 | 503) {
    super("Test Moodle access failed");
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
  operation:
    "core_webservice_get_site_info" | "core_enrol_get_users_courses" | "mod_assign_get_assignments",
  fetcher: typeof fetch,
  parameters: Record<string, string> = {},
): Promise<unknown> {
  const body = new URLSearchParams({
    wstoken: token,
    wsfunction: operation,
    moodlewsrestformat: "json",
    ...parameters,
  });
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
  const value = await moodle(token, "core_enrol_get_users_courses", fetcher, {
    userid: String(userId),
  });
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

async function courseAssignments(token: string, courseIds: number[], fetcher: typeof fetch) {
  const parameters = Object.fromEntries(
    courseIds.map((id, index) => [`courseids[${index}]`, String(id)]),
  );
  const value = await moodle(token, "mod_assign_get_assignments", fetcher, parameters);
  if (!isRecord(value) || !Array.isArray(value.courses) || !Array.isArray(value.warnings)) {
    throw new TestAccessError(502);
  }
  const requested = new Set(courseIds);
  const assignments = value.courses.flatMap((course: unknown) => {
    if (
      !isRecord(course) ||
      !positiveId(course.id) ||
      !requested.delete(course.id) ||
      !Array.isArray(course.assignments)
    ) {
      throw new TestAccessError(502);
    }
    return parseAssignments(course.id, course.assignments);
  });
  const omittedCount = value.warnings.length;
  if (requested.size && !omittedCount) throw new TestAccessError(502);
  return { assignments, omittedCount };
}

function parseAssignments(courseId: number, rows: unknown[]) {
  const seen = new Set<number>();
  return rows.map((row: unknown): DiAssignment => {
    if (
      !isRecord(row) ||
      !positiveId(row.id) ||
      seen.has(row.id) ||
      row.course !== courseId ||
      typeof row.name !== "string" ||
      !row.name.trim() ||
      row.name.length > 1000
    ) {
      throw new TestAccessError(502);
    }
    seen.add(row.id);
    const due = row.duedate;
    if (due !== undefined && due !== null && due !== 0 && (!positiveId(due) || due > 8.64e12)) {
      throw new TestAccessError(502);
    }
    return {
      courseId: String(courseId),
      assignmentId: String(row.id),
      title: row.name.replaceAll("&amp;", "&"),
      dueAtUtc: positiveId(due) ? new Date(due * 1000).toISOString() : null,
      sourceUrl: null,
      submissionState: "unknown",
    };
  });
}

export function createTestMoodleAccess({
  secret,
  secure,
  token,
  inviteHash,
  inviteExpiresAt,
  now = Date.now,
  fetcher = fetch,
}: {
  secret: string;
  secure: boolean;
  token: string;
  inviteHash: string;
  inviteExpiresAt: number;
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
  const grantCookie = createCookie("__nora_test_grant", {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    expires: new Date(inviteExpiresAt),
    secrets: [
      createHmac("sha256", secret)
        .update("nora-qa-grant:" + inviteHash + ":" + inviteExpiresAt)
        .digest("hex"),
    ],
  });
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const expected = Buffer.from(inviteHash, "hex");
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
    if (!origin || (!ORIGINS.includes(origin) && origin !== new URL(request.url).origin)) {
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

  async function hasSession(request: Request) {
    prune();
    const id = await sessionId(request);
    return !!id && sessions.has(id);
  }

  async function hasGrant(request: Request) {
    if (now() >= inviteExpiresAt) return false;
    try {
      const value: unknown = await grantCookie.parse(request.headers.get("Cookie"));
      return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
    } catch {
      return false;
    }
  }

  async function login(request: Request) {
    requirePost(request);
    if (request.headers.get("Sec-Fetch-Site") === "cross-site") {
      throw new TestAccessError(403);
    }
    if (
      request.headers.get("Content-Type")?.split(";")[0] !== "application/x-www-form-urlencoded"
    ) {
      throw new TestAccessError(415);
    }
    const form = new URLSearchParams(await boundedText(request.body, 2048));
    const invite = form.get("invite");
    if (now() >= inviteExpiresAt || expected.length !== 32) throw new TestAccessError(401);
    if (now() - windowStart >= 60_000) {
      windowStart = now();
      loginAttempts = 0;
    }
    if (++loginAttempts > 30) throw new TestAccessError(429);
    const validInvite =
      form.size === 1 &&
      !!invite &&
      /^[A-Za-z0-9_-]{43}$/.test(invite) &&
      timingSafeEqual(expected, digest(invite));
    const validGrant =
      form.size === 1 && form.get("intent") === "login" && (await hasGrant(request));
    if (!validInvite && !validGrant) throw new TestAccessError(401);
    const previous = await sessionId(request);
    return limited(async () => {
      const userId = await identity(token, fetcher);
      const id = randomBytes(32).toString("base64url");
      const serialized = await cookie.serialize(id);
      prune();
      if (previous) sessions.delete(previous);
      if (sessions.size >= MAX_SESSIONS) throw new TestAccessError(429);
      if (now() >= inviteExpiresAt) throw new TestAccessError(401);
      sessions.set(id, { userId, expiresAt: Math.min(now() + SESSION_MS, inviteExpiresAt) });
      return {
        location: "/test/courses",
        cookie: serialized,
        grantCookie: validInvite
          ? await grantCookie.serialize(randomBytes(32).toString("base64url"))
          : null,
      };
    });
  }

  async function withCourses<T>(request: Request, read: (courses: TestCourse[]) => T | Promise<T>) {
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
        const result = await read(courses);
        if (sessions.get(id) !== session || session.expiresAt <= now()) {
          throw new TestAccessError(401);
        }
        return result;
      });
    } catch (error) {
      if (error instanceof TestAccessError && error.status === 401) sessions.delete(id);
      throw error;
    }
  }

  function load(request: Request) {
    return withCourses(request, (courses) => courses);
  }

  function loadCourse(request: Request, courseId: string) {
    return withCourses(request, async (courses) => {
      const course = courses.find((item) => String(item.id) === courseId);
      if (!course) throw new TestAccessError(404);
      const { assignments, omittedCount } = await courseAssignments(token, [course.id], fetcher);
      return { course, assignments, partial: omittedCount > 0 };
    });
  }

  function loadDiDataset(request: Request) {
    return withCourses(request, async (courses) => {
      if (!courses.length) return { courses, assignments: [], omittedCount: 0 };
      const result = await courseAssignments(
        token,
        courses.map(({ id }) => id),
        fetcher,
      );
      return { courses, ...result };
    });
  }

  async function loadOverview(request: Request) {
    const { courses, assignments, omittedCount } = await loadDiDataset(request);
    return { courses, assignments, partial: omittedCount > 0 };
  }

  return { login, hasSession, hasGrant, post, load, loadCourse, loadOverview, loadDiDataset };
}

export function testLoginResponse(result: {
  location: string;
  cookie: string;
  grantCookie: string | null;
}) {
  const headers = new Headers(testPrivateHeaders);
  headers.set("Location", result.location);
  headers.append("Set-Cookie", result.cookie);
  if (result.grantCookie) headers.append("Set-Cookie", result.grantCookie);
  return new Response(null, { status: 303, headers });
}

// The invitation is a separate expiring QA capability, never a Moodle credential.
function invitation() {
  const match = /^([a-f0-9]{64}):(\d{13})$/.exec(process.env.NORA_QA_INVITE ?? "");
  if (!match) return null;
  const expiresAt = Number(match[2]);
  return expiresAt > Date.now() ? { hash: match[1], expiresAt } : null;
}

export function isTestMoodleConfigured() {
  const token = process.env.MOODLE_TOKEN?.trim();
  return !!token && token.length <= 1024 && invitation() !== null;
}

let runtime: ReturnType<typeof createTestMoodleAccess> | undefined;
export function getTestMoodleAccess() {
  const token = process.env.MOODLE_TOKEN?.trim();
  const invite = invitation();
  if (!token || token.length > 1024 || !invite) throw new TestAccessError(503);
  runtime ??= createTestMoodleAccess({
    token,
    inviteHash: invite.hash,
    inviteExpiresAt: invite.expiresAt,
    secret: getRequiredServerEnv("SESSION_SECRET"),
    secure: process.env.NODE_ENV === "production",
  });
  return runtime;
}
