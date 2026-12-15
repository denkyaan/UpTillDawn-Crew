# UpTillDawn Crew

## Node test coverage

- Keep the existing Node test runner. Original runtime tests are in `tests/**/*.test.mjs`; standalone Main Worker tests are in `modern/tests/*.test.mjs`. Inspect the actual runtime entry point and reuse its nearby fixtures. Do not assume the standalone Main Worker and the production OpenNext runtime use identical code paths.
- Use Node.js 24.23.0 or newer with `--test-coverage-include-all`. From the repository root, run `npm run test:coverage -- --parallel-suites --out=artifacts/copilot-coverage` on a clean comparison snapshot. Compare `summary.json` before and after the batch. Start with the largest uncovered areas in related, reachable business flows; keep generated compatibility sources distinct from their authored counterparts.
- Add a coherent batch of executable behavior tests with assertions for expected results, rejected input, failure and retry. Prefer table-driven cases and existing synthetic fixtures. A source-text match, import alone, or invocation without a meaningful assertion is not a behavior test.
- Run focused tests first, then the full coverage command. Report the exact snapshot, tests passed/failed, before/after covered and reported line counts, percentage, files without records, and any unverified paths. Never exclude files, add ignore directives, or weaken assertions to improve the number. Browser execution, SQL, external providers and real devices are separate evidence and must not be presented as Node coverage.
- Use fixtures and loopback only; do not use hosted app credentials, production data, real transactions or outbound provider calls. Do not alter CI permissions, deploy settings or environment secrets. Changes are for review only: do not target the default branch, merge automatically, or deploy.
