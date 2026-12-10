import type { Route } from "./+types/test-login";
import {
  getTestMoodleAccess,
  TestAccessError,
  TestLoginRequired,
  testPrivateHeaders,
} from "../.server/test-moodle-access";

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const result = await getTestMoodleAccess().login(request);
    return new Response(null, {
      status: 303,
      headers: { ...testPrivateHeaders, Location: result.location, "Set-Cookie": result.cookie },
    });
  } catch (error) {
    const status = error instanceof TestAccessError ? error.status : 503;
    const headers = new Headers(testPrivateHeaders);
    if (error instanceof TestLoginRequired) {
      headers.set("WWW-Authenticate", 'Basic realm="Nora QA", charset="UTF-8"');
    }
    return new Response("Тестовий доступ Nora недоступний.", { status, headers });
  }
}

export function action() {
  return new Response("Method not allowed", {
    status: 405,
    headers: { ...testPrivateHeaders, Allow: "GET" },
  });
}
