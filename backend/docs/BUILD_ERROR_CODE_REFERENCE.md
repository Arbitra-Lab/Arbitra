# Build Error Code Reference

A scannable lookup table for error codes emitted by the backend build pipeline (`pnpm run build`, `pnpm run ci`, `./check-all.sh`). For narrative walkthroughs of the most common failures, see [Troubleshooting → Build and Compilation Errors](./TROUBLESHOOTING.md#build-and-compilation-errors).

**Pipeline stages** (from [`check-all.sh`](../check-all.sh)): dependency install → Prettier check → ESLint → `tsc --noEmit` → unit tests → `nest build`.

---

## Table of Contents

- [Dependency Install Errors](#dependency-install-errors)
- [Prettier / Format Errors](#prettier--format-errors)
- [ESLint Errors](#eslint-errors)
- [TypeScript Compiler Errors](#typescript-compiler-errors)
- [Nest Build Errors](#nest-build-errors)
- [Docker Build Errors](#docker-build-errors)

---

## Dependency Install Errors

| Code / Message | Cause | Fix |
|---|---|---|
| `ERR_PNPM_OUTDATED_LOCKFILE` | `package.json` and `pnpm-lock.yaml` are out of sync (install run with `--frozen-lockfile`). | Run `pnpm install` locally to refresh the lockfile, then commit it. |
| `ERR_PNPM_NO_MATCHING_VERSION` | A dependency version range in `package.json` has no matching published version. | Check the registry for the package; pin to an existing version. |
| `ERR_PNPM_PEER_DEP_ISSUES` | Installed packages have unmet or conflicting peer dependencies. | Align peer dependency versions, or add an override in `package.json`. |
| `EACCES` / `permission denied` during install | pnpm store cache owned by another user (common in CI containers). | `sudo chown -R $(whoami) ~/.local/share/pnpm` or clear the CI cache. |

---

## Prettier / Format Errors

| Code / Message | Cause | Fix |
|---|---|---|
| `[error] Code style issues found` | File(s) don't match the Prettier config; `prettier --check` fails the pipeline before lint runs. | Run `npx prettier --write "src/**/*.ts" "test/**/*.ts"` and commit the diff. |
| `SyntaxError` from Prettier parser | Invalid TypeScript syntax Prettier can't parse (usually a stray bracket/decorator). | Fix the syntax error directly; Prettier will not auto-repair invalid code. |

---

## ESLint Errors

| Code / Message | Cause | Fix |
|---|---|---|
| `@typescript-eslint/no-unused-vars` | Declared variable, import, or parameter is never read. | Remove the unused identifier, or prefix with `_` if intentionally unused. |
| `@typescript-eslint/no-explicit-any` | `any` used where a concrete type is expected. | Replace with a proper type/interface, or `unknown` with a narrowing guard. |
| `@typescript-eslint/no-floating-promises` | A Promise-returning call is not awaited or `.catch()`-handled. | Add `await`, return the promise, or explicitly `void` it if fire-and-forget is intended. |
| `import/no-unresolved` | Import path doesn't resolve to a module (typo, missing package, or wrong path alias). | Fix the path, check `tsconfig.json` `baseUrl`/paths, or install the missing package. |
| `Definition for rule 'X' was not found` | `.eslintrc`/`eslint.config.mjs` references a plugin rule that isn't installed. | Install the plugin package declaring the rule, or remove the rule from config. |
| `Parsing error: ... (NN:NN)` | ESLint's TS parser hit invalid or unsupported syntax. | Check for a mismatched TypeScript version between `@typescript-eslint/parser` and `typescript`. |

---

## TypeScript Compiler Errors

Emitted by `npx tsc --noEmit` (type-check stage) and `nest build` (emit stage). Codes are TypeScript's own `TSxxxx` diagnostics.

| Code | Message pattern | Cause | Fix |
|---|---|---|---|
| `TS2307` | `Cannot find module 'X' or its corresponding type declarations` | Missing package, missing `@types/*`, or wrong import path/alias. | Install the package/types, or correct the import path. |
| `TS2304` | `Cannot find name 'X'` | Typo, missing import, or referencing a symbol out of scope. | Import or declare the missing symbol. |
| `TS2322` | `Type 'X' is not assignable to type 'Y'` | Value doesn't match the declared/expected type (common with DTOs and entity fields). | Correct the value's type, widen the target type, or add an explicit cast only if provably safe. |
| `TS2339` | `Property 'X' does not exist on type 'Y'` | Accessing a property not defined on the type (often a typo or an outdated interface). | Fix the property name, or extend the interface/type to include it. |
| `TS2345` | `Argument of type 'X' is not assignable to parameter of type 'Y'` | Function called with a mismatched argument type. | Fix the call site argument, or adjust the function signature. |
| `TS2554` | `Expected N arguments, but got M` | Function/constructor called with the wrong number of arguments. | Match the call to the current signature (common after refactoring a service constructor). |
| `TS2769` | `No overload matches this call` | None of a function's overload signatures accept the given arguments. | Check each overload in the hover info; adjust argument types/order. |
| `TS2740` | `Type 'X' is missing the following properties from type 'Y'` | An object literal is missing required fields of an interface/DTO. | Add the missing properties, or mark them optional if genuinely optional. |
| `TS18046` | `'X' is of type 'unknown'` | Value typed `unknown` (e.g. from `catch (e)`) used without narrowing. | Narrow with `instanceof`/type guard before use. |
| `TS6133` | `'X' is declared but its value is never read` | Unused local/import under `noUnusedLocals`/`noUnusedParameters`. | Remove the unused declaration. |
| `TS1005` | `';' expected` (or similar) | Syntax error — missing punctuation, often from a bad merge. | Fix the syntax at the indicated line/column. |
| `TS2571` | `Object is of type 'unknown'` | Same root cause as `TS18046`; appears in slightly different contexts (e.g. spread of `unknown`). | Narrow or cast with a type guard before use. |
| `TS2531` / `TS2532` | `Object is possibly 'null'` / `'undefined'` | `strictNullChecks` (enabled in [`tsconfig.json`](../tsconfig.json)) caught a potential null/undefined dereference. | Add a null check, optional chaining (`?.`), or non-null assertion only where truly guaranteed. |
| `TS5083` | `Cannot read file 'X'` | `tsconfig.build.json` or an extended config references a path that doesn't exist. | Verify `include`/`exclude`/`extends` paths in [`tsconfig.build.json`](../tsconfig.build.json). |

---

## Nest Build Errors

| Message pattern | Cause | Fix |
|---|---|---|
| `Cannot determine a module for class X` | A provider/controller is used in a module without being declared in `providers`/`controllers`/`imports`. | Add the class to the appropriate module metadata array. |
| `Nest can't resolve dependencies of the X (?, ...)` | A constructor dependency can't be injected — usually a missing `@Injectable()`, missing module export, or circular dependency. | Confirm the dependency is exported by its module and imported where needed; use `forwardRef()` for genuine circular deps. |
| `A circular dependency between modules X and Y` | Two modules import each other directly. | Wrap the import/injection in `forwardRef(() => Module)` on both sides, or extract the shared piece into a third module. |
| `UnknownModuleException` | Nest's DI container was asked to resolve a module that isn't part of the application graph. | Ensure the module is imported in `AppModule` (or the relevant parent module). |
| webpack `Module not found: Error: Can't resolve 'X'` (seen with `--webpack` builds) | Same root cause as `TS2307`, surfaced by webpack instead of `tsc`. | Same fix: install the package or correct the import path. |

---

## Docker Build Errors

| Message pattern | Cause | Fix |
|---|---|---|
| `failed to solve: process "/bin/sh -c pnpm run build" did not complete successfully` | The build failed inside the container for one of the reasons above; the Docker log above this line has the real `tsc`/ESLint error. | Scroll up in the Docker build log to find the underlying TS/ESLint error and fix it per the tables above. |
| `COPY failed: file not found in build context` | `Dockerfile`/`Dockerfile.production` references a path not present in the build context (often excluded by `.dockerignore`). | Check `.dockerignore` and the `COPY` source path. |
| `no matching manifest for linux/arm64 in the manifest list entries` | Base image doesn't publish an arm64 variant (common on Apple Silicon). | Add `--platform=linux/amd64` to the build/run command, or pick a multi-arch base image. |
| `no space left on device` | Docker build cache/layers have filled local or CI disk. | Run `docker system prune -af` (locally) or clear the CI runner's Docker cache. |

---

## Related Documentation

- [Troubleshooting Guide](./TROUBLESHOOTING.md) — narrative walkthroughs with resolution steps and checklists
- [Error Handling](./ERROR_HANDLING.md) — runtime exception taxonomy (not build-time)
- [`check-all.sh`](../check-all.sh) — the local CI pipeline these errors come from
