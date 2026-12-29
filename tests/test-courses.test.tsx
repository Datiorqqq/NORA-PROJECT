import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import * as access from "../app/.server/test-moodle-access";
import TestCourses, { filterCourses } from "../app/routes/test-courses";
import TestCourse, { loader as loadCourse } from "../app/routes/test-course";

const courseFixtures = [
  { id: 1, title: "Прикладна статистика" },
  { id: 2, title: "Машинне навчання" },
];

function render(courses: typeof courseFixtures | null, url = "/test/courses") {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [url] },
      createElement(TestCourses, {
        loaderData: { courses, error: courses === null ? "Тестова сесія завершилася." : null },
      } as Parameters<typeof TestCourses>[0]),
    ),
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

  it("keeps the filter in the link to the matching course", () => {
    const html = render(courseFixtures, "/test/courses?q=статистика");
    expect(html).toContain("Знайдено: 1 із 2");
    expect(html).toContain(`href="/test/courses/1?q=${encodeURIComponent("статистика")}"`);
    expect(html).not.toContain("/test/courses/2");
  });

  it("renders dates in order, puts undated work last and preserves the return filter", async () => {
    type Props = Parameters<typeof TestCourse>[0];
    const makeAssignment = (assignmentId: string, dueAtUtc: string | null) => ({
      assignmentId,
      dueAtUtc,
      courseId: "1",
      title: `Завдання ${assignmentId}`,
      submissionState: "unknown" as const,
      sourceUrl: null,
    });
    const upstream = vi.spyOn(access, "getTestMoodleAccess");
    vi.mocked(access.getTestMoodleAccess, { partial: true }).mockReturnValue({
      loadCourse: async () => ({
        course: courseFixtures[0],
        partial: false,
        assignments: [
          makeAssignment("2", null),
          makeAssignment("3", "2026-12-17T12:00:00.000Z"),
          makeAssignment("1", "2026-12-15T12:00:00.000Z"),
        ],
      }),
    });
    const path = "/test/courses/1?q=Lab+%26+notes";
    let response;
    try {
      response = await loadCourse({
        request: new Request(`https://nora.test${path}`),
        params: { courseId: "1" },
      } as Parameters<typeof loadCourse>[0]);
    } finally {
      upstream.mockRestore();
    }
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(TestCourse, { loaderData: response.data } as Props),
      ),
    );
    expect(html).toContain('href="/test/courses?q=Lab+%26+notes"');
    expect(html.match(/Завдання [123]/g)).toEqual(["Завдання 1", "Завдання 3", "Завдання 2"]);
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
