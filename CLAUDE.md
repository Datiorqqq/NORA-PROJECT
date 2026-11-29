# Claude Code — Nora repository instructions

@CONTRIBUTING.md

The linked `CONTRIBUTING.md` is the canonical project policy. These instructions apply to the entire repository.

- Read the relevant Issue, existing modules and dependency contracts before editing. Work from the actual root cause, with minimal changes and no unrelated refactoring.
- Maintain React Router boundaries: `loader`/`action` for controller responsibilities, React for views, pure TypeScript for domain rules. Apply MVVM hooks only when UI state needs a separate presentation layer.
- Respect SOLID pragmatically. Organize by feature; separate types, constants and focused helpers as needed, but do not manufacture abstractions or duplicate the shared Moodle → DI contract.
- Keep tokens, configuration secrets and identity checks server-side. Do not infer submission status from deadlines or claim fixture checks establish live Moodle access.
- Add and run scoped tests and required repository checks. Report failures and evidence accurately.
- Follow one Issue → one branch → one PR. No direct `main` changes, merge, or deployment without owner authorization.
