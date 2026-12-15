import { data } from "react-router";
import {
  getTestMoodleAccess,
  TestAccessError,
  testPrivateHeaders,
} from "../.server/test-moodle-access";
import type { Route } from "./+types/test-course";
import "./moodle-login.css";
import "./test-courses.css";

const kyivDeadline = new Intl.DateTimeFormat("uk-UA", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Kyiv",
});

export const headers = () => testPrivateHeaders;

export function meta() {
  return [{ title: "Завдання курсу — NORA" }, { name: "robots", content: "noindex" }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  try {
    const course = await getTestMoodleAccess().loadCourse(request, params.courseId);
    return data({ course, error: null }, { headers: testPrivateHeaders });
  } catch (error) {
    const status = error instanceof TestAccessError ? error.status : 503;
    return data({ course: null, error: status }, { status, headers: testPrivateHeaders });
  }
}

export default function TestCourse({ loaderData }: Route.ComponentProps) {
  const { course: result, error } = loaderData;
  const errorMessage =
    error === 401
      ? "Тестова сесія завершилася. Увійди ще раз."
      : error === 404
        ? "Курсу немає у списку твоїх тестових курсів."
        : error === 429
          ? "Забагато запитів. Спробуй пізніше."
          : "Не вдалося завантажити завдання з тестового Moodle. Спробуй пізніше.";

  return (
    <main className="nora-login test-courses-page">
      <section className="test-courses-panel" aria-labelledby="test-course-title">
        <a href="/test/courses">← Мої курси</a>
        <p className="test-course-source">Тестовий Moodle ЛНУ</p>
        <h1 id="test-course-title">{result?.course.title ?? "Завдання курсу"}</h1>
        {result ? (
          <>
            <h2>Завдання й дедлайни</h2>
            {result.partial ? <p role="status">Moodle повернув неповний список завдань.</p> : null}
            {result.assignments.length ? (
              <>
                <p>Час дедлайнів: Київ</p>
                <ul className="test-assignment-list">
                  {result.assignments.map((item) => (
                    <li key={item.assignmentId}>
                      <strong>{item.title}</strong>
                      {item.dueAtUtc ? (
                        <time dateTime={item.dueAtUtc}>
                          {kyivDeadline.format(new Date(item.dueAtUtc))}
                        </time>
                      ) : (
                        <span>Дедлайн не вказано</span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>
                {result.partial
                  ? "Немає доступних завдань для показу."
                  : "У курсі поки немає завдань."}
              </p>
            )}
          </>
        ) : (
          <>
            <p role="alert">{errorMessage}</p>
            {error === 401 ? <a href="/">До тестового входу</a> : null}
          </>
        )}
      </section>
    </main>
  );
}
