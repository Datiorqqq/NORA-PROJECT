import { getRequiredServerEnv } from "../env";
import {
  MoodleDataError,
  MoodleHttpError,
  MoodleInvalidUrlError,
  MoodleTimeoutError,
  MoodleUnavailableError,
} from "./errors";

type MoodleOperation =
  "core_webservice_get_site_info" | "core_enrol_get_users_courses" | "mod_assign_get_assignments";

export async function callMoodle<T>(
  token: string,
  operation: MoodleOperation,
  extraParams: Record<string, number | number[]> = {},
): Promise<T> {
  const baseUrl = getRequiredServerEnv("MOODLE_BASE_URL");
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl);
  } catch {
    throw new MoodleInvalidUrlError();
  }
  if (
    endpoint.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new MoodleInvalidUrlError();
  }
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, "") + "/webservice/rest/server.php";

  const body = new URLSearchParams({
    wstoken: token,
    wsfunction: operation,
    moodlewsrestformat: "json",
  });
  for (const [key, value] of Object.entries(extraParams)) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => body.set(`${key}[${index}]`, String(item)));
    } else {
      body.set(key, String(value));
    }
  }

  const signal = AbortSignal.timeout(5_000);
  let response: Response;
  try {
    response = await fetch(endpoint, { method: "POST", body, redirect: "error", signal });
  } catch {
    if (signal.aborted) throw new MoodleTimeoutError(operation);
    throw new MoodleUnavailableError(operation);
  }
  if (!response.ok) throw new MoodleHttpError(operation, response.status);

  let value: unknown;
  try {
    value = await response.json();
  } catch {
    if (signal.aborted) throw new MoodleTimeoutError(operation);
    throw new MoodleDataError();
  }
  if (value === null || typeof value !== "object") throw new MoodleDataError();
  if ("exception" in value || "errorcode" in value) {
    const code = "errorcode" in value ? value.errorcode : undefined;
    switch (code) {
      case "invalidtoken":
      case "accessexception":
      case "webservice_access_exception":
        throw new MoodleDataError(code);
      default:
        throw new MoodleDataError();
    }
  }
  return value as T;
}
