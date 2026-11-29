# The store

Dashboards defined in code need no database. To keep stored dashboards (customized copies,
dashboards people build, versions, drafts) give the handler a store:

```ts
import { deriveDashboards, nodePostgres } from "derive-dashboards";

// node-postgres: the pool gives the query connection and the store, each write one transaction.
const { connection, store } = nodePostgres(pool);
export const dashboards = deriveDashboards({
	database: store,
	connections: { main: connection },
	/* model, viewer, access */
});
```

Another driver (postgres.js, Neon, PGlite, Kysely, Drizzle) plugs into `postgresStore`, which
takes two small functions instead of a driver or an ORM: one that runs a statement and returns
rows as objects, and one that runs a function inside a transaction on one client.

```ts
import { postgresStore } from "derive-dashboards";

const database = postgresStore({
	run: async (text, params) => (await sql.unsafe(text, [...params])) as Record<string, unknown>[],
	transaction: (fn) => sql.begin((tx) => fn(async (text, params) => await tx.unsafe(text, [...params]))),
});
```

A batch of a draft's commands is one multi-row INSERT; an edit, an undo, a preview and a
publish each take a fixed handful of statements however long the draft is. Draft updates compare the
open state, generation, and revision in the same statement that writes the draft. Reopening
compares the closed state and previous generation before resetting the revision. Discarding a
built-in draft keeps its closed row so a future draft under the same dashboard ID gets a new
generation. The built-in still reads from its code document before its first publish.

## Tables

The library owns its tables, all prefixed `dd_` so they never collide with a host's own. They
are defined once, as data (`TABLES` in `derive-dashboards/core`): one schema that the store,
`createTables` and `generate` all read.

| Table | Holds |
| --- | --- |
| `dd_dashboard` | One row per dashboard: tenant, key, owner and whether a person or an agent, current version (empty until the first publish), the code dashboard it was customized from, and the request that made it (so a retried create makes one). Title and description are projections of the current version's document. |
| `dd_dashboard_version` | Every published version, immutable: its document, its author, the version its draft started from (`based_on`) and, for a restore, the version it brought back (`restored_from`). |
| `dd_dashboard_draft` | One per dashboard and author: the draft document, its revision, the version it started from, and whether it is open. |
| `dd_dashboard_draft_command` | The commands an open draft applied, with their bodies, so a publish on a newer version can replay them. Deleted on publish. |
| `dd_query_log` | Off by default: one row per answered query (`queryLog: true`). |

A composite tenant is stored as JSON plus a hash over its sorted keys and length-prefixed
values, so every lookup and unique index uses one column. Every read checks the stored tenant
itself as well. In an app of one tenant the tenant is `{}`, so every row has the same one.

## Making the tables

There is one schema and no migration history. A release only adds tables, plain indexes, and
columns that are nullable or have a default, so an older database comes up to date without
touching its rows. It never removes or changes a column or key, and never adds a unique key to a
table that already has rows. A test holds every release to this: it compares the schema with
the last release's (`packages/core/test/fixtures/schema-baseline.json`, rewritten by
`pnpm version-packages` at each release).

Put the tables in your own schema, as better-auth's go: generate them for your tool, commit the
file, and regenerate after upgrading so your tool adds what is new.

```sh
derive-dashboards generate --orm drizzle --out src/db/dashboards.schema.ts   # drizzle-kit
derive-dashboards generate --orm sql --dialect postgres --out db/dashboards.sql
```

For a host that runs plain SQL migrations, `--diff` reads your database's catalog and writes
only what it lacks: the missing tables, an `ALTER TABLE ... ADD COLUMN` for each column a newer
release added, and the keys and indexes (`IF NOT EXISTS`). It writes SQL only (`--orm sql`), and
reads the database the config's `database` names. Commit the file as your next migration.

```sh
derive-dashboards generate --orm sql --diff --out db/migrations/0042_dashboards.sql
```

Or let the library do it, on every start, from every instance:

```ts
import { createTables } from "derive-dashboards";
await createTables(database);
```

`createTables` reads the database's catalog (on Postgres, each table where the connection's
`search_path` finds it, so tables kept in a later schema are found, not copied), makes the
tables that are missing (beside the others, in their schema, when they all share one, so your
grants and backups on it cover them), adds to an older
table the columns a newer release added (a required one comes with its default, which rows
already there get), then any keys and indexes it lacks. When another instance makes the same
thing first, it reads the catalog again and runs only what is still missing. A failure it
cannot read past, such as a missing grant, is thrown as it is. `schemaDiff(database)` returns
the statements without running them.

A table that lacks a required column with no default (only an early pre-release made those) is
refused by name (`SchemaMismatchError`): there is no value to give the rows already there.

## Reading

For `default:<key>`, the handler serves the tenant's customized copy when it has one, and the
code-defined document at version 0 otherwise. A stored dashboard is pinned at its current
version for the whole request. Every stored document is read through `loadDocument`: brought
up to the current spec version one step at a time, checked against the schema (an unknown key is
refused and named, except inside a widget's `display` and a plugin's `ext`), and its layout repaired. A document a newer library wrote is refused rather than
guessed at. Code-defined dashboards are checked the same way when the handler is made, so an
invalid one stops the server with every problem named.

## Writing a store for another database

A store is `DashAdapter` from `derive-dashboards/core`: generic reads and writes on the
library's tables, an atomic `transaction`, `classifyError` (unique, serialization, other), and a
`schema` driver that runs DDL and lists the `dd_` tables' columns from the catalog (`CATALOG`
in core holds the query for Postgres and SQLite). `postgresStore` is one; another database gets its own the same way. Run the
contract suite from its tests:

```ts
import { adapterSuite } from "derive-dashboards/testing";

adapterSuite("my store", async () => ({ adapter: myStore(db), close: () => db.end() }));
```

It checks that the schema is made (twice at once, safely), typed rows, every filter operator,
rollback, error classes, and the read path with tenant isolation.
