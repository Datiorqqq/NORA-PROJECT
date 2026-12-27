import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import * as access from "../app/.server/test-moodle-access";
import TestDeadlines, { loader } from "../app/routes/test-deadlines";

const courses = [
  { id: 1, title: "Математика" },
  { id: 2, title: "Статистика" },
  { id: 3, title: "Інформатика" },
];

function assignment(courseId: string, title: string, dueAtUtc: string | null) {
  return {
    courseId,
    title,
    dueAtUtc,
    assignmentId: title,
    sourceUrl: null,
    submissionState: "unknown" as const,
  };
}

function load(search = "") {
  return loader({ request: new Request(`https://nora.test/test/deadlines${search}`) } as Parameters<
    typeof loader
  >[0]);
}

function useMoodle(partial = false) {
  vi.spyOn(access, "getTestMoodleAccess");
  vi.mocked(access.getTestMoodleAccess, { partial: true }).mockReturnValue({
    loadOverview: async () => ({
      courses,
      partial,
      assignments: [
        assignment("1", "Майбутнє завдання", "2030-01-03T12:00:00Z"),
        assignment("2", "Завдання зі статистики", "2030-01-02T12:00:00Z"),
        assignment("1", "Минуле завдання", "2020-01-01T12:00:00Z"),
        assignment("1", "Завдання без дати", null),
      ],
    }),
  });
}

afterEach(() => vi.restoreAllMocks());

it("returns both past and upcoming dated Moodle work in order", async () => {
  useMoodle();
  const result = await load("?period=all");
  expect(result.data.deadlines?.map(({ title }) => title)).toEqual([
    "Минуле завдання",
    "Завдання зі статистики",
    "Майбутнє завдання",
  ]);
  expect(new Headers(result.init?.headers).get("Cache-Control")).toContain("no-store");
});

it("filters by enrolled course and shows the active selection and partial-data warning", async () => {
  useMoodle(true);
  const { data } = await load("?course=2");
  const props = { loaderData: data } as Parameters<typeof TestDeadlines>[0];
  const router = createMemoryRouter(
    [{ path: "/test/deadlines", element: <TestDeadlines {...props} /> }],
    {
      initialEntries: ["/test/deadlines?course=2"],
    },
  );
  const html = renderToStaticMarkup(<RouterProvider router={router} />);
  expect(html).toContain('value="2" selected=""');
  expect(html).toContain('href="/test/courses/2"');
  expect(html).toContain("неповний список");
  expect(html).not.toContain("Минуле завдання");
});

it("allows a course with no deadlines and falls back to all courses for an unknown filter", async () => {
  useMoodle();
  expect((await load("?course=3")).data).toMatchObject({ selectedCourse: "3", deadlines: [] });
  expect((await load("?course=99")).data).toMatchObject({ selectedCourse: "" });
});

it("redirects a missing or expired QA session to sign-in", async () => {
  vi.spyOn(access, "getTestMoodleAccess");
  vi.mocked(access.getTestMoodleAccess, { partial: true }).mockReturnValue({
    loadOverview: async () => {
      throw new access.TestAccessError(401);
    },
  });
  await expect(load()).rejects.toMatchObject({ status: 302 });
});

it("defaults to upcoming and preserves both filters in the empty state", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-16T00:00:00Z"));
  useMoodle();
  expect((await load()).data.deadlines?.map(({ title }) => title)).toEqual([
    "Завдання зі статистики",
    "Майбутнє завдання",
  ]);
  expect((await load("?course=1&period=all")).data.deadlines?.map(({ title }) => title)).toEqual([
    "Минуле завдання",
    "Майбутнє завдання",
  ]);
  const { data } = await load("?course=3&period=upcoming");
  const props = { loaderData: data } as Parameters<typeof TestDeadlines>[0];
  const router = createMemoryRouter(
    [{ path: "/test/deadlines", element: <TestDeadlines {...props} /> }],
    { initialEntries: ["/test/deadlines?course=3&period=upcoming"] },
  );
  const html = renderToStaticMarkup(<RouterProvider router={router} />);
  expect(html).toContain("Майбутніх дедлайнів серед доступних завдань немає.");
  expect(html).toContain('href="/test/deadlines?period=all&amp;course=3"');
  expect(html).toContain('name="period" value="upcoming"');
});
