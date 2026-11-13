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

Like `postgresConnection`, it takes two small functions instead of a driver or an ORM, so it works
with node-postgres, postgres.js, Neon, PGlite, Kysely or Drizzle alike, on the host's own pool
and transactions.

## Tables

The library owns its tables, all prefixed `dd_` so they never collide with a host's own. They
are defined once, as data (`TABLES` in `@derive-dashboards/core`): one schema that the store,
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
itself as well.

## Making the tables

There is one schema and no migration history: before the first release the tables can still
change, and a change means making them again on a fresh database.

> **Before the first release, upgrading can mean dropping the `dd_` tables, and with them every
> saved dashboard, version and draft.** Do not keep dashboards you need in a pre-release.
> Built-in dashboards defined in code are not stored, so they come back as they were. Put them in your own
schema, as better-auth's go. Generate them for your tool and commit the file:

```sh
derive-dashboards generate --orm drizzle --out src/db/dashboards.schema.ts   # drizzle-kit
derive-dashboards generate --orm sql --dialect postgres --out db/dashboards.sql
```

Or let the library make them, in one transaction, skipping any that are there:

```ts
import { createTables } from "derive-dashboards";
await createTables(database); // safe to run from every instance
```

`createTables` then reads every column of each table: tables an older version made are refused by name (`SchemaMismatchError`), since there are no migrations to bring them up; drop the `dd_` tables and run it again. From the first release on, a release will only add tables and nullable columns.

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
`schema` driver that runs DDL. `postgresStore` is one; another database gets its own the same way. Run the
contract suite from its tests:

```ts
import { adapterSuite } from "derive-dashboards/testing";

adapterSuite("my store", async () => ({ adapter: myStore(db), close: () => db.end() }));
```

It checks that the schema is made (twice at once, safely), typed rows, every filter operator,
rollback, error classes, and the read path with tenant isolation.
