# GitHub Copilot — Nora repository instructions

Use [CONTRIBUTING.md](../CONTRIBUTING.md) as the **authoritative project development policy** for every suggestion, edit, review and pull request.

- Respect the active Issue and existing contracts. Prefer minimal, testable changes over broad rewrites.
- Keep React views separate from React Router `loader`/`action` controllers and pure TypeScript domain models. Use a feature-first layout, with `*.types.ts`, `constants.ts` and specialized helpers only where they improve clarity.
- Apply SOLID and established patterns deliberately; avoid unnecessary classes, services, abstractions, duplicate types and generic `utils` modules.
- Never put Moodle tokens, student identity decisions or secrets in client-side code. Do not mistake mock fixtures for real integration evidence.
- Include regression coverage for behavior changes; do not claim tests were run without observed results.
- Use one Issue → one branch → one PR. No direct push to `main`, bypassing reviews or checks, or merging without owner permission.
