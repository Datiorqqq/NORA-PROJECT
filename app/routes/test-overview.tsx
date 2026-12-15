import { data, Link, redirect } from "react-router";
import {
  getTestMoodleAccess,
  TestAccessError,
  testPrivateHeaders,
} from "../.server/test-moodle-access";
import { compareDeadlines } from "../.server/di/sort-helpers";
import type { Route } from "./+types/test-overview";
import { TestNavigation } from "./test-navigation";
import { kyivDeadline } from "./test-deadline-format";
import "./moodle-login.css";
import "./test-courses.css";

export const headers = () => testPrivateHeaders;

export function meta() {
  return [{ title: "Огляд — NORA" }, { name: "robots", content: "noindex" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const { courses, assignments, partial } = await getTestMoodleAccess().loadOverview(request);
    const now = Date.now();
    const titles = new Map(courses.map(({ id, title }) => [String(id), title]));
    const deadlines = assignments
      .flatMap((item) => {
        if (!item.dueAtUtc) return [];
        const dueAt = Date.parse(item.dueAtUtc);
        return dueAt >= now ? [{ item, dueAt, dueAtUtc: item.dueAtUtc }] : [];
      })
      .sort((left, right) => compareDeadlines(left, right))
      .slice(0, 5)
      .map(({ item, dueAtUtc }) => ({
        courseId: item.courseId,
        courseTitle: titles.get(item.courseId),
        assignmentId: item.assignmentId,
        title: item.title,
        dueAtUtc,
      }));
    return data({ deadlines, partial, error: null }, { headers: testPrivateHeaders });
  } catch (error) {
    const status = error instanceof TestAccessError ? error.status : 503;
    if (status === 401) throw redirect("/", { headers: testPrivateHeaders });
    return data(
      {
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

export default function TestOverview({ loaderData }: Route.ComponentProps) {
  const { deadlines, partial, error } = loaderData;
  return (
    <main className="nora-login test-courses-page">
      <section className="test-courses-panel" aria-labelledby="test-overview-title">
        <TestNavigation />
        <p className="test-courses-label">NORA · Тестовий Moodle ЛНУ</p>
        <h1 id="test-overview-title">Огляд</h1>
        <h2>Найближчі дедлайни</h2>
        <Link className="test-course-back" to="/test/deadlines">
          Усі дедлайни
        </Link>
        {error ? <p role="alert">{error}</p> : null}
        {partial ? <p role="status">Moodle повернув неповний список завдань.</p> : null}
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
            {partial
              ? "Серед доступних завдань немає найближчих дедлайнів."
              : "Найближчих дедлайнів немає."}
          </p>
        ) : null}
      </section>
    </main>
  );
}
