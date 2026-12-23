import { readDiRequest, DiInputError } from "./query-input";
import { checkedAssignments, executeDiQuery } from "./query-service";
import type { DiAssignment } from "./types";
import { TestAccessError } from "../test-moodle-access";
import {
  MoodleDataError,
  MoodleHttpError,
  MoodleTimeoutError,
  MoodleUnavailableError,
} from "../moodle/errors";

// #7/#8 must supply this from a verified per-student server session. A signed ID
// alone is not authorization. Never pass the global PoC MOODLE_TOKEN here.
export type DiAuthorization =
  | { status: "unauthenticated" | "forbidden" | "unavailable" }
  | {
      status: "authorized";
      moodleOrigin: string;
      loadOwnAssignments: () => Promise<{
        assignments: readonly DiAssignment[];
        omittedCount: number;
      }>;
    };

type Dependencies = {
  authorize: (request: Request) => Promise<DiAuthorization>;
  now?: () => Date;
};

const headers = { "Cache-Control": "private, no-store" };

function failure(status: number): Response {
  const codes: Record<number, string> = {
    400: "invalid_request",
    401: "unauthorized",
    403: "forbidden",
    405: "method_not_allowed",
    413: "payload_too_large",
    415: "unsupported_media_type",
    429: "too_many_requests",
    502: "moodle_data_error",
    503: "unavailable",
    504: "moodle_timeout",
  };
  return Response.json(
    { error: codes[status] ?? "internal_error" },
    { status, headers: status === 405 ? { ...headers, Allow: "POST" } : headers },
  );
}

function upstreamStatus(error: unknown): number {
  if (error instanceof TestAccessError) {
    return [401, 403, 429, 502, 503].includes(error.status) ? error.status : 502;
  }
  if (error instanceof MoodleTimeoutError) return 504;
  if (error instanceof MoodleUnavailableError) return 503;
  if (error instanceof MoodleHttpError) {
    if (error.status === 401 || error.status === 403) return error.status;
    return 503;
  }
  if (error instanceof MoodleDataError) {
    if (error.errorcode === "invalidtoken") return 401;
    if (["accessexception", "webservice_access_exception"].includes(error.errorcode)) return 403;
  }
  return 502;
}

/** Server action; callers must supply an authorized, request-scoped dataset. */
export function createDiAction({ authorize, now = () => new Date() }: Dependencies) {
  return async ({ request }: { request: Request }): Promise<Response> => {
    const start = performance.now();
    let operation = "unknown";
    let outcome = "error";
    try {
      if (request.method !== "POST") return failure(405);
      let access: DiAuthorization;
      try {
        access = await authorize(request);
      } catch {
        return failure(503);
      }
      if (access.status === "unauthenticated") return failure(401);
      if (access.status === "forbidden") return failure(403);
      if (access.status !== "authorized") return failure(503);

      const query = await readDiRequest(request);
      operation = query.kind;
      let assignments: DiAssignment[];
      let omittedCount: number;
      try {
        const dataset = await access.loadOwnAssignments();
        omittedCount = dataset.omittedCount;
        if (!Number.isSafeInteger(omittedCount) || omittedCount < 0) {
          return failure(502);
        }
        assignments = checkedAssignments(dataset.assignments, access.moodleOrigin);
      } catch (error) {
        return failure(upstreamStatus(error));
      }
      const asOfUtc = now().toISOString();
      const warning = `moodle_omitted:${omittedCount}`;
      if (omittedCount > 0 && query.kind === "study_plan") {
        outcome = "insufficient_data";
        return Response.json(
          {
            operation: query.kind,
            source: "moodle",
            asOfUtc,
            timezone: query.timezone,
            status: outcome,
            plan: null,
            warnings: [warning],
          },
          { headers },
        );
      }
      const result = executeDiQuery(query, assignments, asOfUtc);
      if (omittedCount > 0) {
        outcome = "insufficient_data";
        return Response.json(
          { ...result, status: outcome, warnings: [...result.warnings, warning] },
          { headers },
        );
      }
      outcome = result.status;
      return Response.json(result, { headers });
    } catch (error) {
      return failure(error instanceof DiInputError ? error.status : 500);
    } finally {
      console.info("di_query", {
        operation,
        outcome,
        durationMs: Math.round(performance.now() - start),
      });
    }
  };
}
