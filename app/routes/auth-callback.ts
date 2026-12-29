import { authResponse, getStudentAuth, methodNotAllowed } from "../.server/session";

export function loader({ request }: { request: Request }) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  return authResponse(() => getStudentAuth().callback(request));
}

export function action() {
  return methodNotAllowed("GET");
}
