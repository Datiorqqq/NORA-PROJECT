import { randomBytes } from "node:crypto";
import type { Route } from "./+types/test-login";
import {
  getTestMoodleAccess,
  TestAccessError,
  testPrivateHeaders,
} from "../.server/test-moodle-access";

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const access = getTestMoodleAccess();
    // Always permit fragment redemption even if a stale browser session exists.
    const nonce = randomBytes(18).toString("base64");
    const hasSession = await access.hasSession(request);
    const script = `
      const invite = location.hash.slice(1);
      history.replaceState(null, "", "/test/login");
      if (/^[A-Za-z0-9_-]{43}$/.test(invite)) {
        const form = document.createElement("form");
        form.method = "POST";
        form.action = "/test/login";
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = "invite";
        input.value = invite;
        form.append(input);
        document.body.append(form);
        form.submit();
      } else if (${hasSession}) {
        location.replace("/test/courses");
      }
    `;
    return new Response(
      `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Nora — тестовий вхід</title></head><body><main><h1>Тестова авторизація Nora</h1><p>Для початку відкрийте приватне посилання тестового доступу. Вводити логін, пароль або токен Moodle не потрібно.</p><a href="/">Повернутися</a></main><script nonce="${nonce}">${script}</script></body></html>`,
      {
        headers: {
          ...testPrivateHeaders,
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch {
    return new Response("Тестовий доступ ще не налаштовано або посилання прострочено.", {
      status: 503,
      headers: testPrivateHeaders,
    });
  }
}

export async function action({ request }: Route.ActionArgs) {
  try {
    const result = await getTestMoodleAccess().login(request);
    return new Response(null, {
      status: 303,
      headers: { ...testPrivateHeaders, Location: result.location, "Set-Cookie": result.cookie },
    });
  } catch (error) {
    const status = error instanceof TestAccessError ? error.status : 503;
    return new Response("Тестовий доступ Nora недоступний. Перевірте приватне посилання.", {
      status,
      headers: testPrivateHeaders,
    });
  }
}
