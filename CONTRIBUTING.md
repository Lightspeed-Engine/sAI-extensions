# Contributing

Thank you for helping improve **SAI Cursor Validation** — open tooling for trustworthy Agent activity in Cursor.

**Repository:** https://github.com/Lightspeed-Engine/SAI-Cursor-Validation

## What we welcome

- Bug reports with steps to reproduce (include Cursor version)
- PRs for hooks, `cursor-activity` extension, docs, and tests
- Live validation notes (what your `activity.jsonl` shows on your Cursor build)
- Checklist updates in `cursor/FEATURE-CHECKLIST-2026-05-18.md` when you verify behavior

## Development setup

```bash
git clone https://github.com/Lightspeed-Engine/SAI-Cursor-Validation.git
cd SAI-Cursor-Validation

# Hooks + live log (open this folder in Cursor, run an Agent session)
bash cursor/scripts/install-project-hooks.sh .

# Extension
cd cursor-activity && npm ci && npm run compile

# Tests (regression phases 0–2)
cd .. && bash cursor/scripts/run-phase-tests.sh 2
```

F5 from `cursor-activity/` for Extension Development Host.

## Before you open a PR

1. Run `bash cursor/scripts/run-phase-tests.sh 2`
2. Do not commit `.cursor/activity/` (audit log — gitignored)
3. Keep PRs focused; link to a phase or checklist item when possible

## Code of conduct

Be constructive and specific. We are building **evidence-first** tooling — claims should be backed by logs or tests.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
