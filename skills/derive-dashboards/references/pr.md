# The PR

One PR with everything a reviewer needs to merge it without running it first.

## What goes in

- `dashboards.model.ts`, `dashboards.starters.ts`, the server file, the route, the page and its
  nav entry.
- The store tables as a migration the app's way (`references/connections.md`).
- `DASHBOARDS_SECRET` in `.env.example`, with how to make one (`openssl rand -base64 32`).
- `derive-dashboards.config.ts` (used by the CLI only; say so in the PR).

## The description

```md
## Dashboards

Adds an Insights page: <N> starter dashboards (<titles>) that people can filter, edit and share,
built on Derive Dashboards.

**Tenancy.** Each <organization> sees only its own rows: <K> tables are tied to it, by
`<column>` or through their <parent>. Left out: <tables and why>. `derive-dashboards verify`
passes on the development database (<checks> checks, two tenants and one with none).

**Who can do what.** Everyone signed in views; <who> edits; <who> manages.

**To try it.** Set `DASHBOARDS_SECRET`, run the migration, sign in, open /insights.

**Decisions to confirm.** <each confirm: line from init the user has not answered>
```

Paste `verify`'s last line and `check`'s result into the description. Add a screenshot of the
page when you could open it.

## Before opening it

- `derive-dashboards check` and `verify` pass; `doctor` has no `fix` line.
- The app's own lint and type check pass on the files you touched.
- No server import in client code (`import type` only).
