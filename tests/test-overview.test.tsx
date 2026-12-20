import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import * as access from "../app/.server/test-moodle-access";
import TestOverview, { loader } from "../app/routes/test-overview";

const args = {
  request: new Request("https://nora.test/test/overview"),
} as Parameters<typeof loader>[0];

afterEach(() => vi.restoreAllMocks());

it("redirects expired sessions without serving deadlines", async () => {
  vi.spyOn(access, "getTestMoodleAccess");
  vi.mocked(access.getTestMoodleAccess, { partial: true }).mockReturnValue({
    loadOverview: async () => {
      throw new access.TestAccessError(401);
    },
  });
  await expect(loader(args)).rejects.toMatchObject({ status: 302 });
});

it("shows the five earliest upcoming deadlines, warns about partial results and links to courses", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-16T12:00:00Z"));
  vi.spyOn(access, "getTestMoodleAccess");
  const assignment = (title: string, dueAtUtc: string | null) => ({
    assignmentId: title,
    courseId: "1",
    title,
    dueAtUtc,
    sourceUrl: null,
    submissionState: "unknown" as const,
  });
  vi.mocked(access.getTestMoodleAccess, { partial: true }).mockReturnValue({
    loadOverview: async () => ({
      courses: [{ id: 1, title: "Статистика" }],
      partial: true,
      assignments: [
        ...[22, 21, 20, 19, 18, 17].map((day) =>
          assignment(`Завдання ${day}`, `2026-12-${day}T12:00:00Z`),
        ),
        assignment("Прострочене", "2026-12-15T12:00:00Z"),
        assignment("Без дати", null),
      ],
    }),
  });
  const { data } = await loader(args);
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={["/test/overview"]}>
      <TestOverview {...({ loaderData: data } as Parameters<typeof TestOverview>[0])} />
    </MemoryRouter>,
  );
  expect(html.match(/Завдання \d+/g)).toEqual([
    "Завдання 17",
    "Завдання 18",
    "Завдання 19",
    "Завдання 20",
    "Завдання 21",
  ]);
  expect(html).not.toContain("Прострочене");
  expect(html).not.toContain("Без дати");
  expect(html).toContain("неповний список");
  expect(html).toContain("14:00");
  expect(html).toContain('href="/test/courses/1"');
});
