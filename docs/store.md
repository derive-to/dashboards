# The store

Dashboards defined in code need no database. To keep stored dashboards (customized copies,
dashboards people build, versions, drafts) give the handler a store adapter:

```ts
import { deriveDashboards, migrate } from "derive-dashboards";
import { kyselyAdapter } from "@derive-dashboards/kysely-adapter";
// or: import { drizzleAdapter } from "@derive-dashboards/drizzle-adapter";

const database = kyselyAdapter(db); // the host's own Kysely instance, on a pool
await migrate(database); // once per deploy; safe to run from every instance

export const dashboards = deriveDashboards({ database, /* model, viewer, access, sources */ });
```

## Tables

The library owns its tables, all prefixed `dd_` so they never collide with a host's own. They
are defined once, as data (`TABLES` in `@derive-dashboards/core`); migrations, the adapters
and `generate` read that one definition.

| Table | Holds |
| --- | --- |
| `dd_dashboard` | One row per dashboard: tenant, key, owner, current version, the code dashboard it was customized from. Title and description are projections of the current version's document. |
| `dd_dashboard_version` | Every published version, immutable. |
| `dd_dashboard_draft`, `dd_dashboard_draft_command`, `dd_dashboard_merge` | Drafts, their applied commands and stored merges (the editor, M2). |
| `dd_saved_query` | Saved free queries. |
| `dd_query_log` | Off by default: one row per answered query (`queryLog: true`). |
| `dd_migration` | The migration ledger. |

A composite tenant is stored as JSON plus a hash over its sorted keys and length-prefixed
values, so every lookup and unique index uses one column. Every read checks the stored tenant
itself as well.

## Migrations

`migrate(adapter)` holds the database's one migration lock (a Postgres advisory lock, plus a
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

## Writing an adapter

An adapter is `DashAdapter` from `@derive-dashboards/core`: generic reads and writes on the
library's tables, an atomic `transaction`, `classifyError` (unique, serialization, other), and a
`migration` driver. A SQL ORM only says how to run a statement: build it on `sqlAdapter` from
`derive-dashboards/adapter`, as the Kysely and Drizzle adapters do. Then run the contract suite
from your tests:

```ts
import { adapterSuite } from "derive-dashboards/testing";

adapterSuite("my ORM on Postgres", async () => ({ adapter: myAdapter(db), close: () => db.end() }));
```

It checks migrations and the lock, typed rows, every filter operator, rollback, error classes,
the read path with tenant isolation, and an upgrade of a populated database.
