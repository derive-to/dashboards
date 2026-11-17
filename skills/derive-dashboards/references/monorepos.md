# Monorepos

`scan` run at the repo root finds the product's app (the workspace package with a web framework
and the most dependencies, so `apps/web`, not `apps/docs`) and says so: `App: next in apps/web`.

## Where each file goes

| File | Where |
| --- | --- |
| `derive-dashboards.config.ts`, `dashboards.model.ts`, `dashboards.starters.ts` | The repo root, next to each other. Run every CLI command from the root. |
| The server file (`dashboards.ts`), the route, the page | The app package (`apps/web/...`), importing the model and starters by relative path (`../../dashboards.model`). |
| The store migration | Where the app's migrations live (`packages/prisma/migrations/...`, `packages/database/migration/...`). |

Why the root: the CLI loads the config the way the app's tooling would, through the nearest
`tsconfig.json`. An app package's tsconfig usually extends a shared workspace config; when that
package is not built or installed the CLI loads the config without path aliases. Import with
relative paths in the config and it always loads.

## Installing

Add the package to the app package, not the root:

```bash
pnpm --filter web add derive-dashboards
```

(`yarn workspace web add`, `npm install -w apps/web`). `scan` prints the right line.

## The pool

A Prisma monorepo has no shared `pg` pool. Make one beside the server file from the same
`DATABASE_URL` (`references/connections.md`), and import the same file from the config.
