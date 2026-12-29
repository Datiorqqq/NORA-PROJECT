import { getRequiredServerEnv, MissingServerConfigurationError } from "./env";
import { createStudentAuth, privateHeaders, StudentAuthError } from "./auth/student-auth";
import type { MoodleAuthProvider } from "./auth/student-auth";

// #6 has not established a supported browser-to-personal-Moodle credential exchange.
// The adapter is intentionally disabled; never substitute the shared test token.
function getProvider(): MoodleAuthProvider | null {
  return null;
}

let runtime: ReturnType<typeof createStudentAuth> | undefined;
let configuration: string | undefined;

export function getStudentAuth() {
  const secret = getRequiredServerEnv("SESSION_SECRET");
  const origin = process.env.NORA_PUBLIC_ORIGIN?.trim() || null;
  const secure = process.env.NODE_ENV === "production";
  const key = JSON.stringify([secret, origin, secure]);
  if (!runtime || configuration !== key) {
    runtime = createStudentAuth({ provider: getProvider(), origin, secret, secure });
    configuration = key;
  }
  return runtime;
}

export function requireStudentSession(request: Request) {
  return getStudentAuth().requireStudentSession(request);
}

export function methodNotAllowed(allow: string) {
  return Response.json(
    { error: "Method not allowed" },
    { status: 405, headers: { ...privateHeaders, Allow: allow } },
  );
}

export async function authResponse(run: () => Promise<Response>) {
  try {
    return await run();
  } catch (error) {
    const status = error instanceof StudentAuthError ? error.status : 503;
    const message =
      error instanceof MissingServerConfigurationError
        ? "Session configuration unavailable"
        : {
            400: "Invalid authentication callback",
            401: "Unauthorized",
            403: "Forbidden",
            503: "Authentication unavailable",
          }[status];
    return Response.json({ error: message }, { status, headers: privateHeaders });
  }
}
