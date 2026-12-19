# Mutation Testing

Passing tests and high line coverage don't guarantee tests actually assert
anything meaningful — a test can execute a line of code without checking
its result. Mutation testing closes that gap: it introduces small, deliberate
bugs ("mutants") into the source and re-runs the tests. If a test fails, the
mutant is **killed**. If every test still passes, the mutant **survived** —
meaning no test would catch that bug in production.

## Tool

The backend uses [Stryker](https://stryker-mutator.io/) (`@stryker-mutator/core`
+ `@stryker-mutator/jest-runner`), configured in `backend/stryker.config.json`.

```bash
cd backend
pnpm run test:mutation         # full scoped run
pnpm run test:mutation:fast    # quick run, utils only — use while iterating
pnpm run test:mutation:report  # turn reports/mutation/mutation.json into reports/mutation/SUMMARY.md
```

## What gets mutated

`mutate` in `stryker.config.json` is scoped to files that actually contain
business logic:

```
src/**/*.service.ts
src/**/*.utils.ts
src/**/*.guard.ts
src/**/*.interceptor.ts
src/**/*.pipe.ts
src/**/*.filter.ts
src/**/*.strategy.ts
```

Controllers, modules, DTOs, and entities are excluded — they're mostly
declarative wiring with no branches or arithmetic for a mutant to hide in, so
mutating them only adds noise and dilutes the score.

`src/modules/kyc/**` and `src/modules/reviews/**` are currently excluded.
Their test suites fail on `main` independent of mutation testing (a missing
`KycExpiryService` test provider, a stale `Kyc` entity mock, and a
`FindOptionsWhere.createdAt` type error in `review-moderation.service.ts`) —
Stryker needs a fully green baseline to run at all, since every mutant is
scored against that baseline. **Remove these exclusions once those suites are
fixed**, both in `stryker.config.json` (`mutate`) and `jest.stryker.config.js`
(`testPathIgnorePatterns`).

Stryker's default mutator set already covers what the task asked for —
arithmetic operators, logical/boolean inversions, conditional boundaries,
equality operators, string literals, etc. — with no extra configuration
needed; see the [mutator reference](https://stryker-mutator.io/docs/mutation-testing-elements/supported-mutators/).

The TypeScript type checker plugin was deliberately left disabled: it
type-checks the whole project (not just mutated files) before the first
mutant runs, and the codebase currently has a handful of pre-existing,
unrelated type errors (`analytics.controller.ts`, `kyc.service.spec.ts`,
`review-moderation.service.ts`) that would block every run. Invalid mutants
still get caught — just at Jest/ts-jest runtime instead of in a separate
checker pass, which costs some speed, not correctness.

## Threshold

```json
"thresholds": { "high": 80, "low": 60, "break": 80 }
```

`break: 80` means `stryker run` (and therefore CI) exits non-zero if the
mutation score drops below 80%.

## Reading results

`pnpm run test:mutation` produces:

- `reports/mutation/mutation.html` — interactive report, open in a browser
- `reports/mutation/mutation.json` — raw machine-readable report
- `reports/mutation/SUMMARY.md` (via `test:mutation:report`) — per-file score
  table plus, for every survived mutant, the mutator, location, and a
  concrete recommendation (e.g. "assert the exact numeric result" for a
  surviving `ArithmeticOperator` mutant, "add a test for the opposite branch"
  for a surviving `ConditionalExpression`/`LogicalOperator` mutant, "add a
  test that exercises this line" for `NoCoverage`).

## CI

`.github/workflows/backend-mutation-testing.yml` runs the full scoped suite
on push to `main`, weekly on a schedule, and on manual dispatch, uploading
the HTML/JSON/summary report as a build artifact. It intentionally does not
run on every pull request — mutation testing re-runs the test suite once per
mutant, so a full run is much slower than a normal test pass; running it on
PRs would need Stryker's incremental mode scoped to the diff, which isn't set
up yet.
