import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Home, { loader, meta } from "../app/routes/home";

describe("Moodle login page", () => {
  it("declares the Nora title and foundation status", () => {
    expect(meta()).toEqual([{ title: "Вхід у Moodle — Nora" }]);
    expect(loader()).toEqual({ service: "Nora", status: "foundation" });
  });

  it("disables regular SSO and opens only the test Moodle without a fake session", () => {
    const html = renderToStaticMarkup(createElement(Home));

    expect(html).toContain("auth-form-wrap");
    expect(html).toContain("nora-mark");
    expect(html).toContain("auth-lava");
    expect(html).toContain('<button type="button" class="btn moodle-option-button" disabled=""');
    expect(html).toContain('action="https://e-test.lnu.edu.ua/login/index.php"');
    expect(html).not.toContain("https://e-learning.lnu.edu.ua/login/index.php");
    expect(html).toContain('<button type="submit" class="btn moodle-test-login-button">');
    expect(html).toContain("Тестова авторизація");
    expect(html).toContain("Інтеграція з Moodle працює в тестовому режимі.");
    expect(html).toContain('method="get"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');

    expect(html).toContain("Сесію Nora цей крок");
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain('name="email"');
    expect(html).not.toContain('name="token"');
  });
});
