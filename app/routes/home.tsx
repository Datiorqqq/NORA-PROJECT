import { useEffect, useState } from "react";
import { data } from "react-router";
import type { Route } from "./+types/home";
import {
  getTestMoodleAccess,
  isTestMoodleConfigured,
  TestAccessError,
  testLoginResponse,
  testPrivateHeaders,
} from "../.server/test-moodle-access";
import "./moodle-login.css";

function NoraLogo() {
  return (
    <span className="brand-logo nora-mark" aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none">
        <path fill="currentColor" d="M9 11h10l15 16-9 7-7-8v12L9 51zM35 41l8-11 5 5 6-3v23H44z" />
        <path
          fill="var(--nora-mark-accent)"
          d="M9 11h10l15 16-7 5.44zM37.91 37 43 30l5 5 6-3v23z"
        />
        <path fill="#e5a629" d="m47 4 3 10 10 3-10 3-3 10-3-10-10-3 10-3z" />
        <path fill="#e5a629" d="M5 61 22 38l8 8z" />
        <path fill="currentColor" d="M22 38 45 19 30 46z" />
      </svg>
    </span>
  );
}

export function meta() {
  return [{ title: "Вхід у Moodle — Nora" }];
}

export const headers = () => testPrivateHeaders;

export async function loader({ request }: Route.LoaderArgs) {
  const testAccessEnabled = isTestMoodleConfigured();
  let testAccessGranted = false;
  if (testAccessEnabled) {
    try {
      testAccessGranted = await getTestMoodleAccess().hasGrant(request);
    } catch {
      // Invalid server configuration must not enable an anonymous test account.
    }
  }
  return { service: "Nora", status: "foundation", testAccessEnabled, testAccessGranted };
}

export async function action({ request }: Route.ActionArgs) {
  try {
    return testLoginResponse(await getTestMoodleAccess().login(request));
  } catch (error) {
    return data(
      { testError: true },
      {
        status: error instanceof TestAccessError ? error.status : 503,
        headers: testPrivateHeaders,
      },
    );
  }
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  useEffect(() => {
    const invite = window.location.hash.slice(1);
    if (!invite || !/^[A-Za-z0-9_-]{43}$/.test(invite)) return;
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
    if (!loaderData.testAccessEnabled) return;
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/?index";
    const field = document.createElement("input");
    field.type = "hidden";
    field.name = "invite";
    field.value = invite;
    form.append(field);
    document.body.append(form);
    form.submit();
  }, [loaderData.testAccessEnabled]);

  const [language, setLanguage] = useState<"uk" | "en">("uk");
  const [darkMode, setDarkMode] = useState(false);
  const tr = (en: string, uk: string) => (language === "uk" ? uk : en);

  return (
    <div className={`nora-login app-shell theme-slate${darkMode ? " dark" : ""}`} lang={language}>
      <main className="auth-page">
        <div className="auth-lava" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <section className="auth-form-panel" aria-labelledby="moodle-login-title">
          <div className="auth-toolbar">
            <button
              type="button"
              className="btn language-toggle"
              aria-label={tr("Switch language to Ukrainian", "Змінити мову на англійську")}
              onClick={() => setLanguage(language === "uk" ? "en" : "uk")}
            >
              <span className={language === "en" ? "active" : ""}>EN</span>
              <span className={language === "uk" ? "active" : ""}>UA</span>
            </button>
            <button
              type="button"
              className="btn auth-theme-toggle"
              aria-label={tr("Dark theme", "Темна тема")}
              aria-pressed={darkMode}
              onClick={() => setDarkMode(!darkMode)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z" />
              </svg>
            </button>
          </div>
          <div className="auth-form-wrap">
            <div className="auth-mobile-brand">
              <NoraLogo />
            </div>
            <h1 className="auth-form-title" id="moodle-login-title">
              {tr("Sign in to NORA", "Увійдіть у NORA")}
            </h1>
            <p className="auth-form-subtitle">
              {tr(
                "Moodle integration is running in test mode.",
                "Інтеграція з Moodle працює в тестовому режимі.",
              )}
            </p>
            <div className="moodle-login-option">
              <button type="button" className="btn moodle-option-button" disabled>
                <span className="moodle-option-icon" aria-hidden="true">
                  <svg
                    width="19"
                    height="19"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m2 9 10-5 10 5-10 5L2 9Z" />
                    <path d="M6 11.5V16c3.4 2.7 8.6 2.7 12 0v-4.5M22 9v7" />
                  </svg>
                </span>
                <span className="moodle-option-copy">
                  <strong>{tr("Continue with Moodle", "Продовжити через Moodle")}</strong>
                  <small>{tr("Microsoft 365 — unavailable", "Microsoft 365 — недоступно")}</small>
                </span>
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M14 7l5 5-5 5" />
                </svg>
              </button>
            </div>
            <form className="moodle-test-login-option" action="/?index" method="post">
              <input type="hidden" name="intent" value="login" />
              <button
                type="submit"
                className="btn moodle-test-login-button"
                disabled={!loaderData.testAccessGranted}
              >
                {tr("Test sign-in", "Тестова авторизація")}
              </button>
            </form>
            <p className="auth-placeholder-note" role="note">
              {tr(
                "Test sign-in uses the server Moodle token. Regular sign-in is unavailable until SSO integration.",
                "Тестовий вхід використовує серверний токен Moodle. Основний вхід недоступний до інтеграції SSO.",
              )}
            </p>
            {actionData?.testError && (
              <p className="auth-placeholder-note" role="alert">
                {tr("Test sign-in failed.", "Не вдалося виконати тестовий вхід.")}
              </p>
            )}
            {loaderData.testAccessEnabled && !loaderData.testAccessGranted && (
              <p className="auth-placeholder-note" role="status">
                {tr(
                  "Open your private access link once.",
                  "Один раз відкрийте приватне посилання доступу.",
                )}
              </p>
            )}
            {!loaderData.testAccessEnabled && (
              <p className="auth-placeholder-note" role="status">
                {tr(
                  "Protected test access is not configured.",
                  "Захищений тестовий доступ ще не налаштовано.",
                )}
              </p>
            )}
            <p className="auth-support">
              {tr(
                "Need help? Contact the university IT service desk.",
                "Потрібна допомога? Зверніться до ІТ-служби університету.",
              )}
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
