# ChatGPT / Codex — Nora repository instructions

Applies to the entire repository. Before editing, read [CONTRIBUTING.md](CONTRIBUTING.md); it is the **single source of truth** for architecture, code quality, testing, security and Git workflow.

- Follow the assigned GitHub Issue and its acceptance criteria. Inspect existing code and dependent contracts first; make the smallest necessary change. Do not silently widen scope.
- Use React Router `loader`/`action` for HTTP controllers, React components for views and pure TypeScript functions for domain logic. For complex UI state, use a focused view-model hook where useful; do not introduce a redundant MVC/MVVM framework.
- Apply SOLID and design patterns when they solve a concrete problem. Group code by feature and separate `*.types.ts`, `constants.ts` and focused helpers **only as needed**; avoid parallel domain models and generic catch-all utilities.
- Keep secrets, Moodle credentials and authorization on the server. Respect student-data isolation; never use fake identity or mock-only results as proof of live integration.
- Add relevant regression tests for changed behavior. Run the existing appropriate checks and report observed results; never claim an unrun test or browser flow passed.
- One Issue → one branch → one PR. Never push directly to `main`, bypass checks, merge, or deploy without explicit authorization. Leave blocked work accurately labeled.
