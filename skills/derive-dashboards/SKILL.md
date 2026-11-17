---
name: derive-dashboards
description: Add Derive Dashboards (embedded, editable dashboards over your own Postgres, under your tenants and row rules) to a TypeScript app and open a PR, or change an app that has them. Use when asked to add dashboards, analytics, insights, reports, charts or metrics pages to an app, to describe tables as a model, to mount the dashboards handler, to wire it to the app's sign-in, to check that no tenant sees another's rows, or to show or theme a dashboard.
---

# Derive Dashboards

One npm package, `derive-dashboards`: the server (`derive-dashboards`), the model and types
(`derive-dashboards/core`), the UI (`derive-dashboards/react`, `derive-dashboards/recharts`) and a
`derive-dashboards` command. Docs: https://github.com/derive-to/dashboards/tree/main/docs
(`llms.txt` at the repo root indexes every page).

The job ends in a PR that works for a signed-in person, with proof that no tenant reads another's
rows. The CLI does the parts that need the database; you do the parts that need the app's code.

## 1. Scan

```bash
npx derive-dashboards scan
```

It names the framework, auth library, ORM, database drivers and package manager, and with a
config it reads the database and ranks how the data splits into tenants. It ends with the steps
left, in order. Say what it found in one short list before changing anything.

In a monorepo, `scan` at the root names the app package (`App: next in apps/web`): keep the
config, model and starters at the root and the route and page in that package
(`references/monorepos.md`).

Stop and say so when the app's data is not in Postgres (MySQL, SQLite, Mongo): the built-in
engine reads Postgres; anything else needs a custom data layer (`docs/custom-data-layer.md`),
which is a bigger job to agree on first.

## 2. Install and config

Install `derive-dashboards` with the app's package manager, and `react recharts` when the app
renders React. Write `derive-dashboards.config.ts` at the app's root, importing the pool or client
the app already has (never a second connection string):

```ts
import { defineConfig } from "derive-dashboards/cli";
import { nodePostgres } from "derive-dashboards";
import { pool } from "./src/db"; // the app's own pg Pool

const { connection, store } = nodePostgres(pool);
export default defineConfig({ connection, database: store, close: () => pool.end() });
```

Not node-postgres (Prisma, Drizzle on postgres.js, Neon)? See `references/connections.md`.
Run `npx derive-dashboards scan` again: it now reads the tables.

## 3. Model

```bash
npx derive-dashboards init --tenant auto
```

`auto` takes the tenant only when one table clearly is (an organization, team or workspace that
most tables reach by a column or a required foreign key); otherwise it lists the candidates and
stops. Then **ask the user** which tenant is right, naming the candidates, and run
`init --tenant key=column`. No candidate means an app of one tenant: run plain `init`.

Read every `confirm:` line it prints and act on it with the user (`references/model.md` says how):
tables left out, sources every member of a tenant reads in full, hidden secret columns,
timestamps without a zone. Leave out tables no customer should chart (internal logs, jobs,
webhooks) with `init --exclude a,b --force` rather than by hand. Add the model to the config
(`model`), then `npx derive-dashboards check` must pass.

## 4. Starter dashboards

Pick the two or three tables the product is about (Bookings, Documents, Responses, not
logs or settings) and name them:

```bash
npx derive-dashboards add dashboards --sources Booking,EventType
```

It writes `dashboards.starters.ts`: one dashboard per source (totals against the period before,
a weekly trend, bars by fields with few values, the top related rows), after running every tile
once against the database. Without `--sources` it picks three itself, which can be internal
tables. Add the starters to the config (`dashboards: STARTERS`): from then on `check` runs every
tile of them, so a starter you edit by hand is proved too. Rename titles to the app's words;
remove what makes no sense for the product. Don't hand-write SQL for tiles: tiles are queries
over the model.

## 5. Server

One file (for example `src/dashboards.ts`):

```ts
import { deriveDashboards, nodePostgres } from "derive-dashboards";
import { model } from "../dashboards.model";
import { STARTERS } from "../dashboards.starters";

const { connection, store } = nodePostgres(pool);
export const dashboards = deriveDashboards({
	model,
	viewer, // from the app's sign-in: references/auth.md
	access: { can }, // who views, edits and manages: references/model.md#access
	connections: { main: connection },
	database: store,
	dashboards: STARTERS,
	secret: process.env.DASHBOARDS_SECRET,
});
```

- `viewer`: use the recipe for the app's auth library in `references/auth.md`
  (`betterAuthViewer`, or `sessionViewer` for Clerk, Auth.js, Supabase and the rest). A person
  with no tenant picked must be `null`, never a viewer without a tenant.
- `can`: map the app's own roles (`references/model.md#access`). Ask the user who may edit.
- Store tables: `npx derive-dashboards generate --orm drizzle --out <path>` (or `--orm sql`
  for Prisma, Kysely and raw SQL migrations) and add a migration the app's way;
  `create-tables` only for an app with no migration tool.
- Mount `dashboards.handler` at `/api/dashboards/*`: one route per framework in
  `references/frameworks.md`. Add `DASHBOARDS_SECRET` to `.env.example`.

## 6. Page (required)

The job is not done without the page: a route behind the app's sign-in and an entry in its nav,
built the way its other pages are (same layout, same auth guard). Find an existing page that
lists something and copy its shape.

```tsx
import "derive-dashboards/react/theme.css";
import { createDashboardsClient, Dashboard, DashboardList, DashboardsProvider } from "derive-dashboards/react";
import { RECHARTS_RENDERERS } from "derive-dashboards/recharts";
import type { dashboards } from "../server/dashboards"; // the type only

const client = createDashboardsClient<typeof dashboards>();

<DashboardsProvider client={client} renderers={RECHARTS_RENDERERS} viewerKey={user.id}>
	<Dashboard id="default:task" />
</DashboardsProvider>;
```

Next.js: the provider and dashboards go in a `"use client"` file. A Tailwind app imports
`theme.css` after its own CSS. To own the filter bar's code in a shadcn app:
`npx derive-dashboards add filter-bar`.

## 7. Prove it

```bash
npx derive-dashboards doctor
npx derive-dashboards verify
```

`doctor` prints each piece as `ok` or `fix`; fix every `fix` line first. `verify` reads the
app's data as its two biggest tenants and one with no rows, through the library, and compares
every source with a count written by hand. It is read-only. It fails when a source reads
another tenant's rows, misses its own, or when two ways to the tenant (a table's own
`organization_id` and its project's) disagree. With fewer than two tenants in the development
database, seed a second one the app's way and run it again. Never open the PR with `verify` failing.

When `verify` fails:

- `library N, by hand M` with N > M: a leak. Stop; the model ties a source to the wrong tenant.
- `library 0` on a source with a policy: the broadest viewer still reads nothing, so the
  policy's rules name roles or attributes the viewer never has. Check the viewer.
- `the two ways to the tenant disagree`: the table's own tenant column and its parent's
  disagree in the data. Ask which is right; tie the source by that one.
- `could not run: ...`: the reason is the database's. Fix what it names.

Then open the page signed in, and check it in a browser if you can: the starters load, a filter
changes the tiles, Edit appears for an editor. `references/pr.md` has the PR description.

## Agents

Two MCP tools let an agent ask questions and edit dashboards as itself: `docs/mcp.md`.

## Do not

- Do not import server code into the client bundle; import its type only.
- Do not bypass `viewer` or `access` to make a dashboard load; a refusal names its reason.
- Do not guess the tenant when `init --tenant auto` stops: ask.
- Do not edit `dd_` tables by hand; use the store, `generate` or `create-tables`.
- Do not hand-write SQL for tiles.

## Upgrading

Read the changelog for the new version. Regenerate the store schema (`generate --orm … --out …`) and apply it with your migration tool, or run `create-tables`, which adds what a newer release needs.
An owned filter-bar copy: commit, `npx derive-dashboards add filter-bar --overwrite`, then put
the app's own changes back from `git diff`.
