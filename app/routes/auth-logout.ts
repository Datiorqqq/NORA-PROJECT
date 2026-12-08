import { authResponse, getStudentAuth, methodNotAllowed } from "../.server/session";

export function loader() {
  return methodNotAllowed("POST");
}

export function action({ request }: { request: Request }) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  return authResponse(() => getStudentAuth().logout(request));
}
