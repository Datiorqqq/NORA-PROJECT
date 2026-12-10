import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Home, { loader, meta } from "../app/routes/home";

describe("Moodle login page", () => {
  it("declares the Nora title and foundation status", async () => {
    expect(meta()).toEqual([{ title: "Вхід у Moodle — Nora" }]);
    vi.stubEnv("MOODLE_TOKEN", "");
    const args = { request: new Request("https://nora.qdip.ai/") } as Parameters<typeof loader>[0];
    expect(await loader(args)).toEqual({
      service: "Nora",
      status: "foundation",
      testAccessEnabled: false,
      testAccessGranted: false,
    });
    vi.unstubAllEnvs();
  });

  it("disables regular SSO and opens the protected test entry without a token field", () => {
    const html = renderToStaticMarkup(
      createElement(Home, {
        loaderData: {
          service: "Nora",
          status: "foundation",
          testAccessEnabled: true,
          testAccessGranted: true,
        },
      } as React.ComponentProps<typeof Home>),
    );

    expect(html).toContain("auth-form-wrap");
    expect(html).toContain("nora-mark");
    expect(html).toContain("auth-lava");
    expect(html).toContain('<button type="button" class="btn moodle-option-button" disabled=""');
    expect(html).toContain('action="/?index"');
    expect(html).not.toContain("https://e-learning.lnu.edu.ua/login/index.php");
    expect(html).toContain('<button type="submit" class="btn moodle-test-login-button">');
    expect(html).toContain("Тестова авторизація");
    expect(html).toContain("Інтеграція з Moodle працює в тестовому режимі.");
    expect(html).toContain('method="post"');
    expect(html).not.toContain('target="_blank"');
    expect(html).toContain("Тестовий вхід використовує серверний токен Moodle");
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain('name="email"');
    expect(html).not.toContain('name="token"');
  });
});

it("does not offer an anonymous visitor access to the shared test account", () => {
  const html = renderToStaticMarkup(
    createElement(Home, {
      loaderData: {
        service: "Nora",
        status: "foundation",
        testAccessEnabled: true,
        testAccessGranted: false,
      },
    } as React.ComponentProps<typeof Home>),
  );
  expect(html).toContain('class="btn moodle-test-login-button" disabled=""');
});
