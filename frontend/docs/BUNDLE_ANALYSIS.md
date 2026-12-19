# Bundle Analysis

How to measure the frontend's JavaScript bundle before and after an optimization. This applies to Next.js 16.2, the version pinned in `package.json`.

## Where to Get Sizes

`pnpm run build` uses Turbopack, and Next.js 16 no longer prints `Size` or `First Load JS` in the build output. Use the built-in analyzer instead:

```bash
cd frontend

# Start an interactive report (port 4000 by default)
pnpm exec next experimental-analyze

# Or only write the report to .next/diagnostics/analyze
pnpm exec next experimental-analyze --output
```

The command is experimental and may be renamed in later releases. To keep a baseline, copy the output directory elsewhere before running it again.

## What Is Already in Place

| Technique | Where |
| --- | --- |
| Deferred loading with `next/dynamic` | Property map, wallet connect button, document modals |
| `optimizePackageImports` | `lucide-react`, `date-fns`, `recharts`, `framer-motion` (see `next.config.ts`) |
| Route-level code splitting | Automatic with the App Router |

The `webpack` block in `next.config.ts` does not affect Turbopack builds. Make bundling changes through Turbopack or Next.js options.

## What to Check

Large dependencies worth locating in the report:

| Dependency | Example importer |
| --- | --- |
| `recharts` | `components/dashboard/MicroCharts.tsx` |
| `framer-motion` | `components/landing/Hero.tsx` |
| `@stellar/stellar-sdk` | `lib/contracts/soroban-client.ts` |
| `leaflet` | `components/properties/PropertyMap.tsx` |
| `react-pdf`, `pdfjs-dist` | `components/documents/DocumentPreview.tsx` |

For each one, check which routes load it and whether it is needed for the first render.

## Recording a Change

Include these in the pull request:

| Field | Before | After |
| --- | --- | --- |
| Route measured | | |
| Compressed client JavaScript | | |
| Largest modules | | |
| Load time, with throttling profile | | |

Measure load time against a production build (`pnpm run build`, then `pnpm run start`), not the development server.

CI builds the frontend but does not enforce a bundle size limit.

## References

- [Next.js package bundling guide](https://nextjs.org/docs/app/guides/package-bundling)
- [Upgrading to Next.js 16](https://nextjs.org/docs/app/guides/upgrading/version-16)
