import { data, redirect } from "react-router";
import type { Route } from "./+types/test-courses";
import {
  getTestMoodleAccess,
  TestAccessError,
  testPrivateHeaders,
  type TestCourse,
} from "../.server/test-moodle-access";
import "./moodle-login.css";

export const headers = () => testPrivateHeaders;

function status(error: unknown) {
  return error instanceof TestAccessError ? error.status : 503;
}

function message(code: number) {
  switch (code) {
    case 401:
      return "Тестова сесія відсутня, завершилася або доступ Moodle недійсний.";
    case 400:
    case 413:
    case 415:
      return "Некоректний тестовий запит.";
    case 403:
      return "Запит відхилено.";
    case 429:
      return "Забагато запитів. Спробуйте пізніше.";
    case 503:
      return "Захищений тестовий доступ ще не налаштовано.";
    default:
      return "Тестовий Moodle тимчасово недоступний.";
  }
}

export function meta() {
  return [{ title: "Тестові курси — Nora" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const courses = await getTestMoodleAccess().load(request);
    return data({ courses, error: null }, { headers: testPrivateHeaders });
  } catch (error) {
    const code = status(error);
    return data<{ courses: TestCourse[] | null; error: string | null }>(
      { courses: null, error: message(code) },
      { status: code, headers: testPrivateHeaders },
    );
  }
}

export async function action({ request }: Route.ActionArgs) {
  try {
    const result = await getTestMoodleAccess().post(request);
    return redirect(result.location, {
      status: 303,
      headers: { ...testPrivateHeaders, "Set-Cookie": result.cookie },
    });
  } catch (error) {
    const code = status(error);
    return data({ error: message(code) }, { status: code, headers: testPrivateHeaders });
  }
}

export default function TestCourses({ loaderData, actionData }: Route.ComponentProps) {
  const { courses, error } = loaderData;
  return (
    <main className="nora-login test-courses-page">
      <section className="test-courses-panel" aria-labelledby="test-courses-title">
        <p className="test-courses-label">NORA · Тестовий режим Moodle</p>
        <h1 id="test-courses-title">Мої курси</h1>
        {actionData?.error || error ? <p role="alert">{actionData?.error ?? error}</p> : null}
        {courses !== null ? (
          <>
            <p>Джерело: тестовий Moodle ЛНУ. Доступ лише для читання.</p>
            <p>Курсів: {courses.length}</p>
            {courses.length === 0 ? (
              <p>На тестовому обліковому записі немає курсів.</p>
            ) : (
              <ul className="test-courses-list">
                {courses.map((course) => (
                  <li key={course.id}>{course.title}</li>
                ))}
              </ul>
            )}
            <form method="post" action="/test/courses">
              <input type="hidden" name="intent" value="logout" />
              <button type="submit" className="btn test-courses-exit">
                Вийти з тестової сесії
              </button>
            </form>
          </>
        ) : (
          <a href="/">Повернутися до тестового входу</a>
        )}
      </section>
    </main>
  );
}
