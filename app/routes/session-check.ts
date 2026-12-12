import type { Route } from "./+types/session-check";
import { getRequiredServerEnv, MissingServerConfigurationError } from "../.server/env";

const headers = { "Cache-Control": "private, no-store" };

function methodNotAllowed() {
  return Response.json(
    { error: "Method not allowed" },
    { status: 405, headers: { ...headers, Allow: "POST" } },
  );
}

export function loader() {
  return methodNotAllowed();
}

export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed();

  try {
    getRequiredServerEnv("SESSION_SECRET");

    // #7 must establish a verified personal Moodle session before this endpoint
    // can report authentication. A signed studentId alone is not authorization.
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  } catch (error) {
    if (error instanceof MissingServerConfigurationError) {
      return Response.json(
        { error: "Session configuration unavailable" },
        { status: 503, headers },
      );
    }
    throw error;
  }
}
