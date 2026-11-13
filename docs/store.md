# The store

Dashboards defined in code need no database. To keep stored dashboards (customized copies,
dashboards people build, versions, drafts) give the handler a store:

```ts
import { deriveDashboards, postgresStore } from "derive-dashboards";

// The host's own driver: run a statement (rows as objects), and run a transaction.
const database = postgresStore({
	run: async (text, params) => (await pool.query(text, [...params])).rows,
	transaction: (fn) => inTransaction(pool, fn), // BEGIN, fn(run on that client), COMMIT or ROLLBACK
});
export const dashboards = deriveDashboards({ database, /* model, viewer, access, sources */ });
```

Like `postgresSource`, it takes two small functions instead of a driver or an ORM, so it works
with node-postgres, postgres.js, Neon, PGlite, Kysely or Drizzle alike, on the host's own pool
and transactions.

## Tables

The library owns its tables, all prefixed `dd_` so they never collide with a host's own. They
are defined once, as data (`TABLES` in `@derive-dashboards/core`); migrations, the store
and `generate` read that one definition.

| Table | Holds |
| --- | --- |
| `dd_dashboard` | One row per dashboard: tenant, key, owner and whether a person or an agent, current version (empty until the first publish), the code dashboard it was customized from. Title and description are projections of the current version's document. |
| `dd_dashboard_version` | Every published version, immutable: its document, its author, the version its draft started from (`based_on`) and, once restore exists, the version it restored (`restored_from`). |
| `dd_dashboard_draft` | One per dashboard and author: the draft document, its revision, the version it started from, and whether it is open. |
| `dd_dashboard_draft_command` | The commands an open draft applied, with their bodies, so a publish on a newer version can replay them. Deleted on publish. |
| `dd_query_log` | Off by default: one row per answered query (`queryLog: true`). |
| `dd_migration` | The ledger of `migrate`, when the library migrates its own tables. |

A composite tenant is stored as JSON plus a hash over its sorted keys and length-prefixed
values, so every lookup and unique index uses one column. Every read checks the stored tenant
itself as well.

## Migrations

The tables belong in your own migrations, as better-auth's do. Generate them for your tool and
commit the file:

```sh
derive-dashboards generate --orm drizzle --out src/db/dashboards.schema.ts   # drizzle-kit
derive-dashboards generate --orm sql --dialect postgres --out migrations/0042_dashboards.sql
```

After upgrading the library, generate again and migrate the difference. A release only adds
tables and nullable columns; it never renames, retypes or drops one.

With no migration tool, let the library do it instead, once per deploy:

```ts
import { migrate } from "derive-dashboards";
await migrate(database); // safe to run from every instance
```

`migrate(store)` holds the database's one migration lock (a Postgres advisory lock, plus a
lock in the process), creates the ledger if needed, and applies each unit not yet recorded, in
its own transaction with its ledger row. A unit already applied with different statements is
refused (`MigrationChecksumError`): the schema grows by new units, never by editing old ones.

## Reading

For `default:<key>`, the handler serves the tenant's customized copy when it has one, and the
code-defined document at version 0 otherwise. A stored dashboard is pinned at its current
version for the whole request. Every stored document is read through `loadDocument`: brought
up to the current spec version one step at a time, checked against the schema (unknown keys
survive), and its layout repaired. A document a newer library wrote is refused rather than
guessed at. Code-defined dashboards are checked the same way when the handler is made, so an
invalid one stops the server with every problem named.

## Writing a store for another database

A store is `DashAdapter` from `@derive-dashboards/core`: generic reads and writes on the
library's tables, an atomic `transaction`, `classifyError` (unique, serialization, other), and a
`migration` driver. `postgresStore` is one; another database gets its own the same way. Run the
contract suite from its tests:

```ts
import { adapterSuite } from "derive-dashboards/testing";

adapterSuite("my store", async () => ({ adapter: myStore(db), close: () => db.end() }));
```

It checks migrations and the lock, typed rows, every filter operator, rollback, error classes,
the read path with tenant isolation, and an upgrade of a populated database.
