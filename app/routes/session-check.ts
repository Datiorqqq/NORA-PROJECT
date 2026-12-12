import { authResponse, methodNotAllowed, requireStudentSession } from "../.server/session";
import { privateHeaders } from "../.server/auth/student-auth";

export function loader() {
  return methodNotAllowed("POST");
}

export function action({ request }: { request: Request }) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  return authResponse(async () => {
    await requireStudentSession(request);
    return Response.json({ authenticated: true }, { headers: privateHeaders });
  });
}
