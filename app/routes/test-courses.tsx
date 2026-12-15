import { useState } from "react";
import { data, redirect } from "react-router";
import type { Route } from "./+types/test-courses";
import {
  getTestMoodleAccess,
  TestAccessError,
  testPrivateHeaders,
  type TestCourse,
} from "../.server/test-moodle-access";
import "./moodle-login.css";
import "./test-courses.css";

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

export function filterCourses(courses: TestCourse[], search: string) {
  const terms = search.trim().toLocaleLowerCase("uk").split(/\s+/);
  return courses.filter(({ title }) => {
    const normalizedTitle = title.toLocaleLowerCase("uk");
    return terms.every((term) => normalizedTitle.includes(term));
  });
}

function CourseList({ courses }: { courses: TestCourse[] }) {
  const [search, setSearch] = useState("");
  const results = filterCourses(courses, search);

  if (courses.length === 0) {
    return <p className="test-courses-empty">На тестовому обліковому записі немає курсів.</p>;
  }

  return (
    <>
      <div className="test-courses-search">
        <label htmlFor="test-course-search">Знайти курс</label>
        <div className="test-courses-search-controls">
          <input
            id="test-course-search"
            type="search"
            placeholder="Введи назву курсу"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          {search !== "" ? (
            <button type="button" className="btn" onClick={() => setSearch("")}>
              Очистити
            </button>
          ) : null}
        </div>
      </div>
      <p className="test-courses-count" role="status">
        {search.trim()
          ? `Знайдено: ${results.length} із ${courses.length}`
          : `Курсів: ${courses.length}`}
      </p>
      {results.length === 0 ? (
        <p className="test-courses-empty">Курсів за цією назвою немає. Спробуй інший запит.</p>
      ) : (
        <ul className="test-courses-list">
          {results.map((course) => (
            <li key={course.id}>
              <a href={`/test/courses/${course.id}`}>{course.title}</a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function TestCourses({ loaderData, actionData }: Route.ComponentProps) {
  const { courses, error } = loaderData;
  return (
    <main className="nora-login test-courses-page">
      <section className="test-courses-panel" aria-labelledby="test-courses-title">
        <header className="test-courses-heading">
          <div>
            <p className="test-courses-label">NORA · Тестовий Moodle ЛНУ</p>
            <h1 id="test-courses-title">Мої курси</h1>
          </div>
          {courses !== null ? (
            <form method="post" action="/test/courses">
              <input type="hidden" name="intent" value="logout" />
              <button type="submit" className="btn test-courses-exit">
                Вийти з тестової сесії
              </button>
            </form>
          ) : null}
        </header>
        {actionData?.error || error ? <p role="alert">{actionData?.error ?? error}</p> : null}
        {courses !== null ? (
          <CourseList courses={courses} />
        ) : (
          <a href="/">Повернутися до тестового входу</a>
        )}
      </section>
    </main>
  );
}
