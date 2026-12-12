import type { Route } from "./+types/test-login";
import {
  getTestMoodleAccess,
  TestAccessError,
  testLoginResponse,
  testPrivateHeaders,
} from "../.server/test-moodle-access";

// The browser preserves the fragment when following this redirect.
export function loader() {
  return new Response(null, {
    status: 303,
    headers: { ...testPrivateHeaders, Location: "/" },
  });
}

export async function action({ request }: Route.ActionArgs) {
  try {
    return testLoginResponse(await getTestMoodleAccess().login(request));
  } catch (error) {
    return new Response("Тестовий доступ Nora недоступний.", {
      status: error instanceof TestAccessError ? error.status : 503,
      headers: testPrivateHeaders,
    });
  }
}
