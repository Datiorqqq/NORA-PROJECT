import { createHash, randomBytes } from "node:crypto";
import { createCookie } from "react-router";

export type StudentCredential = {
  studentId: string;
  moodleToken: string;
  expiresAt: number;
};

export type LoginFlow = {
  state: string;
  nonce: string;
  codeVerifier: string;
  codeChallenge: string;
  redirectUri: string;
};

type Verification =
  { status: "valid"; studentId: string } | { status: "unauthorized" | "forbidden" | "unavailable" };

// Implement only after #6 confirms the protocol and its personal Moodle credential.
export interface MoodleAuthProvider {
  authorizationOrigin: string;
  start(flow: LoginFlow): Promise<string>;
  complete(query: URLSearchParams, flow: LoginFlow): Promise<StudentCredential>;
  verify(credential: StudentCredential): Promise<Verification>;
}

export class StudentAuthError extends Error {
  constructor(public status: 400 | 401 | 403 | 503) {
    super("Student authentication failed");
  }
}

export const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

const SESSION_MS = 60 * 60 * 1000;
const LOGIN_MS = 5 * 60 * 1000;
const MAX_RECORDS = 512;
const random = () => randomBytes(32).toString("base64url");

type Expiring = { expiresAt: number };

function prune<T extends Expiring>(records: Map<string, T>, now: number) {
  for (const [id, record] of records) {
    if (record.expiresAt <= now) records.delete(id);
  }
  if (records.size >= MAX_RECORDS) throw new StudentAuthError(503);
}

function active<T extends Expiring>(records: Map<string, T>, id: string | null, now: number) {
  if (!id) return undefined;
  const record = records.get(id);
  if (record && record.expiresAt <= now) {
    records.delete(id);
    return undefined;
  }
  return record;
}

async function cookieId(cookie: ReturnType<typeof createCookie>, request: Request) {
  try {
    const value: unknown = await cookie.parse(request.headers.get("Cookie"));
    return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function createStudentAuth({
  provider,
  origin,
  secret,
  secure,
  now = Date.now,
}: {
  provider: MoodleAuthProvider | null;
  origin: string | null;
  secret: string;
  secure: boolean;
  now?: () => number;
}) {
  if (
    origin &&
    (new URL(origin).origin !== origin || (secure && new URL(origin).protocol !== "https:"))
  ) {
    throw new StudentAuthError(503);
  }

  // Bounded single-runtime server storage; restarts invalidate sessions.
  const sessions = new Map<string, StudentCredential>();
  const pending = new Map<string, LoginFlow & Expiring & { used: boolean }>();
  const options = {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    secrets: [secret],
  };
  const sessionCookie = createCookie("__nora_session", { ...options, maxAge: SESSION_MS / 1000 });
  const loginCookie = createCookie("__nora_login", { ...options, maxAge: LOGIN_MS / 1000 });

  function requireOrigin(request: Request) {
    if (!origin) throw new StudentAuthError(503);
    if (request.headers.get("Origin") !== origin) throw new StudentAuthError(403);
  }

  async function verify(credential: StudentCredential) {
    if (
      !provider ||
      typeof credential.studentId !== "string" ||
      !credential.studentId.trim() ||
      typeof credential.moodleToken !== "string" ||
      !credential.moodleToken.trim() ||
      !Number.isFinite(credential.expiresAt) ||
      credential.expiresAt <= now()
    ) {
      throw new StudentAuthError(401);
    }
    const result = await provider.verify(credential);
    if (result.status === "unavailable") throw new StudentAuthError(503);
    if (result.status === "forbidden") throw new StudentAuthError(403);
    if (
      result.status !== "valid" ||
      result.studentId !== credential.studentId ||
      credential.expiresAt <= now()
    ) {
      throw new StudentAuthError(401);
    }
  }

  async function login(request: Request) {
    if (!provider || !origin) throw new StudentAuthError(503);
    requireOrigin(request);
    const previous = await cookieId(loginCookie, request);
    if (previous) pending.delete(previous);
    prune(pending, now());

    const id = random();
    const codeVerifier = random();
    const flow = {
      state: random(),
      nonce: random(),
      codeVerifier,
      codeChallenge: createHash("sha256").update(codeVerifier).digest("base64url"),
      redirectUri: origin + "/auth/callback",
      expiresAt: now() + LOGIN_MS,
      used: false,
    };
    // Reserve before awaiting to enforce the capacity limit under concurrent requests.
    pending.set(id, flow);
    try {
      const url = new URL(await provider.start(flow));
      if (
        url.protocol !== "https:" ||
        url.origin !== provider.authorizationOrigin ||
        url.username ||
        url.password
      ) {
        throw new StudentAuthError(503);
      }
      return new Response(null, {
        status: 303,
        headers: {
          ...privateHeaders,
          Location: url.href,
          "Set-Cookie": await loginCookie.serialize(id),
        },
      });
    } catch (error) {
      pending.delete(id);
      throw error;
    }
  }

  async function callback(request: Request) {
    if (!provider || !origin) throw new StudentAuthError(503);
    const id = await cookieId(loginCookie, request);
    const flow = active(pending, id, now());
    const query = new URL(request.url).searchParams;
    if (
      !id ||
      !flow ||
      flow.used ||
      query.getAll("state").length !== 1 ||
      query.get("state") !== flow.state
    ) {
      throw new StudentAuthError(400);
    }
    // Consume state once, but retain the transaction so logout can cancel an in-flight exchange.
    flow.used = true;
    try {
      const credential = await provider.complete(query, flow);
      await verify(credential);
      const previous = await cookieId(sessionCookie, request);
      const sessionId = random();
      const headers = new Headers({ ...privateHeaders, Location: "/" });
      headers.append("Set-Cookie", await sessionCookie.serialize(sessionId));
      headers.append("Set-Cookie", await loginCookie.serialize("", { maxAge: 0 }));
      if (active(pending, id, now()) !== flow || credential.expiresAt <= now()) {
        throw new StudentAuthError(401);
      }
      if (previous) sessions.delete(previous);
      prune(sessions, now());
      sessions.set(sessionId, {
        ...credential,
        expiresAt: Math.min(credential.expiresAt, now() + SESSION_MS),
      });
      return new Response(null, { status: 303, headers });
    } finally {
      pending.delete(id);
    }
  }

  async function requireStudentSession(request: Request): Promise<StudentCredential> {
    const id = await cookieId(sessionCookie, request);
    const credential = active(sessions, id, now());
    if (!id || !credential) throw new StudentAuthError(401);
    try {
      await verify(credential);
      if (sessions.get(id) !== credential) throw new StudentAuthError(401);
    } catch (error) {
      if (error instanceof StudentAuthError && error.status !== 503) sessions.delete(id);
      throw error;
    }
    return { ...credential };
  }

  async function logout(request: Request) {
    requireOrigin(request);
    const id = await cookieId(sessionCookie, request);
    const loginId = await cookieId(loginCookie, request);
    if (id) sessions.delete(id);
    if (loginId) pending.delete(loginId);
    const headers = new Headers(privateHeaders);
    headers.append("Set-Cookie", await sessionCookie.serialize("", { maxAge: 0 }));
    headers.append("Set-Cookie", await loginCookie.serialize("", { maxAge: 0 }));
    return new Response(null, { status: 204, headers });
  }

  return { login, callback, requireStudentSession, logout };
}
