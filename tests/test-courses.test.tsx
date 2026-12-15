import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import TestCourses, { filterCourses } from "../app/routes/test-courses";
import TestCourse from "../app/routes/test-course";

const courseFixtures = [
  { id: 1, title: "Прикладна статистика" },
  { id: 2, title: "Машинне навчання" },
];

function render(courses: typeof courseFixtures | null) {
  return renderToStaticMarkup(
    createElement(TestCourses, {
      loaderData: { courses, error: courses === null ? "Тестова сесія завершилася." : null },
    } as Parameters<typeof TestCourses>[0]),
  );
}

describe("QA course list", () => {
  it("matches words in any order and ignores case and extra spaces", () => {
    expect(filterCourses(courseFixtures, "  СТАТИСТИКА   прикладна  ")).toEqual([
      courseFixtures[0],
    ]);
    expect(filterCourses(courseFixtures, "статистика навчання")).toEqual([]);
    expect(filterCourses(courseFixtures, " ")).toEqual(courseFixtures);
  });

  it("shows delivered course titles and keeps the logout action", () => {
    const html = render(courseFixtures);
    expect(html).toContain('for="test-course-search"');
    expect(html).toContain("Курсів: 2");
    expect(html).toContain(courseFixtures[0].title);
    expect(html).toContain('href="/test/courses/1"');
    expect(html).toContain('name="intent" value="logout"');
  });

  it("renders the Moodle deadline in Kyiv time and keeps a missing deadline explicit", () => {
    type Props = Parameters<typeof TestCourse>[0];
    const makeAssignment = (assignmentId: string, dueAtUtc: string | null) => ({
      assignmentId,
      dueAtUtc,
      courseId: "1",
      title: "Завдання",
      submissionState: "unknown" as const,
      sourceUrl: null,
    });
    const html = renderToStaticMarkup(
      createElement(TestCourse, {
        loaderData: {
          error: null,
          course: {
            course: courseFixtures[0],
            partial: false,
            assignments: [
              makeAssignment("1", "2026-12-15T12:00:00.000Z"),
              makeAssignment("2", null),
            ],
          },
        },
      } as Props),
    );
    expect(html).toContain("14:00");
    expect(html).toContain('dateTime="2026-12-15T12:00:00.000Z"');
    expect(html).toContain("Дедлайн не вказано");
  });

  it("distinguishes an empty account from a missing session", () => {
    expect(render([])).toContain("немає курсів");
    const denied = render(null);
    expect(denied).toContain('role="alert"');
    expect(denied).toContain('href="/"');
    expect(denied).not.toContain("test-course-search");
  });
});
