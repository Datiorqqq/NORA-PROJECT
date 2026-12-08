import { useState } from "react";
import "./moodle-login.css";

const MOODLE_LOGIN_URL = "https://e-learning.lnu.edu.ua/login/index.php";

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

export function loader() {
  return { service: "Nora", status: "foundation" };
}

export default function Home() {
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
                "Use your university account to sign in to Moodle.",
                "Скористайтеся обліковим записом університету для входу в Moodle.",
              )}
            </p>
            <form
              className="moodle-login-option"
              action={MOODLE_LOGIN_URL}
              method="get"
              target="_blank"
              rel="noopener noreferrer"
            >
              <button type="submit" className="btn moodle-option-button">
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
                  <small>Microsoft 365</small>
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
            </form>
            <p className="auth-placeholder-note">
              {tr("On the Moodle sign-in page, choose", "На сторінці входу Moodle виберіть")}{" "}
              <strong>OpenID Connect</strong>.
            </p>
            <p className="auth-placeholder-note" role="note">
              {tr(
                "This opens the official Moodle sign-in. It does not create a Nora session yet.",
                "Сесію Nora цей крок ще не створює: персональна інтеграція з Moodle готується.",
              )}
            </p>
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
