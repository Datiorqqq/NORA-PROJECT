import { data, Form, Link, redirect } from "react-router";
import {
  getTestMoodleAccess,
  TestAccessError,
  testPrivateHeaders,
} from "../.server/test-moodle-access";
import { compareDeadlines } from "../.server/di/sort-helpers";
import type { Route } from "./+types/test-deadlines";
import { TestNavigation } from "./test-navigation";
import { kyivDeadline } from "./test-deadline-format";
import "./moodle-login.css";
import "./test-courses.css";

export const headers = () => testPrivateHeaders;

export function meta() {
  return [{ title: "Дедлайни — NORA" }, { name: "robots", content: "noindex" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const { courses, assignments, partial } = await getTestMoodleAccess().loadOverview(request);
    const params = new URL(request.url).searchParams;
    const requestedCourse = params.get("course");
    const period = params.get("period") === "all" ? "all" : "upcoming";
    const now = Date.now();
    const titles = new Map(courses.map(({ id, title }) => [String(id), title]));
    const selectedCourse = requestedCourse && titles.has(requestedCourse) ? requestedCourse : "";
    const deadlines = assignments
      .flatMap((item) => {
        const { courseId, dueAtUtc } = item;
        if (!dueAtUtc || (selectedCourse && courseId !== selectedCourse)) return [];
        const dueAt = Date.parse(dueAtUtc);
        if (!Number.isFinite(dueAt) || (period === "upcoming" && dueAt < now)) return [];
        return [{ item, dueAtUtc, dueAt }];
      })
      .sort((left, right) => compareDeadlines(left, right))
      .map(({ item, dueAtUtc }) => ({
        assignmentId: item.assignmentId,
        courseId: item.courseId,
        courseTitle: titles.get(item.courseId),
        title: item.title,
        dueAtUtc,
      }));

    return data(
      { courses, selectedCourse, period, deadlines, partial, error: null },
      {
        headers: testPrivateHeaders,
      },
    );
  } catch (error) {
    const status = error instanceof TestAccessError ? error.status : 503;
    if (status === 401) throw redirect("/", { headers: testPrivateHeaders });
    return data(
      {
        courses: [],
        selectedCourse: "",
        period: "upcoming",
        deadlines: null,
        partial: false,
        error:
          status === 429
            ? "Забагато запитів. Спробуйте пізніше."
            : "Не вдалося завантажити дедлайни з тестового Moodle.",
      },
      { status, headers: testPrivateHeaders },
    );
  }
}

export default function TestDeadlines({ loaderData }: Route.ComponentProps) {
  const { courses, selectedCourse, period, deadlines, partial, error } = loaderData;
  const filterUrl = (nextPeriod: "upcoming" | "all") =>
    "?" +
    new URLSearchParams({
      period: nextPeriod,
      ...(selectedCourse ? { course: selectedCourse } : {}),
    });

  return (
    <main className="nora-login test-courses-page">
      <section className="test-courses-panel" aria-labelledby="test-deadlines-title">
        <TestNavigation />
        <p className="test-courses-label">NORA · Тестовий Moodle ЛНУ</p>
        <h1 id="test-deadlines-title">Дедлайни</h1>
        {error ? <p role="alert">{error}</p> : null}
        {partial ? <p role="status">Moodle повернув неповний список завдань.</p> : null}
        {deadlines !== null ? (
          <nav className="test-deadline-period" aria-label="Період дедлайнів">
            <Link
              to={filterUrl("upcoming")}
              aria-current={period === "upcoming" ? "true" : undefined}
            >
              Майбутні
            </Link>
            <Link to={filterUrl("all")} aria-current={period === "all" ? "true" : undefined}>
              Усі
            </Link>
          </nav>
        ) : null}
        {courses.length ? (
          <Form method="get" className="test-courses-search">
            <input type="hidden" name="period" value={period} />
            <label htmlFor="test-deadline-course">Курс</label>
            <div className="test-courses-search-controls">
              <select
                id="test-deadline-course"
                name="course"
                key={selectedCourse}
                defaultValue={selectedCourse}
              >
                <option value="">Усі курси</option>
                {courses.map(({ id, title }) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn">
                Застосувати
              </button>
            </div>
          </Form>
        ) : null}
        {deadlines?.length ? (
          <>
            <p>Час дедлайнів: Київ</p>
            <ul className="test-assignment-list test-overview-deadlines">
              {deadlines.map((deadline) => (
                <li key={`${deadline.courseId}:${deadline.assignmentId}`}>
                  <div>
                    <strong>{deadline.title}</strong>
                    <Link className="test-course-back" to={`/test/courses/${deadline.courseId}`}>
                      {deadline.courseTitle}
                    </Link>
                  </div>
                  <time dateTime={deadline.dueAtUtc}>
                    {kyivDeadline.format(new Date(deadline.dueAtUtc))}
                  </time>
                </li>
              ))}
            </ul>
          </>
        ) : deadlines ? (
          <p>
            {period === "upcoming"
              ? "Майбутніх дедлайнів серед доступних завдань немає. "
              : partial
                ? "Серед доступних завдань немає дедлайнів."
                : selectedCourse
                  ? "У цьому курсі немає дедлайнів."
                  : "У ваших курсах немає дедлайнів."}
            {period === "upcoming" ? (
              <Link to={filterUrl("all")}>Показати всі дедлайни</Link>
            ) : null}
          </p>
        ) : null}
      </section>
    </main>
  );
}
