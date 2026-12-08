import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Home, { loader, meta } from "../app/routes/home";

describe("Moodle login page", () => {
  it("declares the Nora title and foundation status", () => {
    expect(meta()).toEqual([{ title: "Вхід у Moodle — Nora" }]);
    vi.stubEnv("NORA_QA_PRIVATE_ACCESS", "0");
    expect(loader()).toEqual({ service: "Nora", status: "foundation", testAccessEnabled: false });
    vi.unstubAllEnvs();
  });

  it("disables regular SSO and renders one-click test access without credential inputs", () => {
    const html = renderToStaticMarkup(
      createElement(Home, {
        loaderData: { service: "Nora", status: "foundation", testAccessEnabled: true },
      } as React.ComponentProps<typeof Home>),
    );

    expect(html).toContain("auth-form-wrap");
    expect(html).toContain("nora-mark");
    expect(html).toContain("auth-lava");
    expect(html).toContain('<button type="button" class="btn moodle-option-button" disabled=""');
    expect(html).toContain('action="/test/courses"');
    expect(html).not.toContain("https://e-learning.lnu.edu.ua/login/index.php");
    expect(html).toContain('<button type="submit" class="btn moodle-test-login-button">');
    expect(html).toContain("Тестова авторизація");
    expect(html).toContain("Інтеграція з Moodle працює в тестовому режимі.");
    expect(html).toContain('method="post"');
    expect(html).not.toContain('target="_blank"');
    expect(html).toContain("Тестовий доступ лише для читання");
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain('name="email"');
    expect(html).not.toContain('name="token"');
  });
});
