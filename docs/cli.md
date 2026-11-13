# The CLI

`@derive-dashboards/cli` installs a `derive-dashboards` command. It reads
`derive-dashboards.config.ts` from the current folder (Node 22.18 or later runs it as is):

```ts
import { defineConfig } from "@derive-dashboards/cli";

export default defineConfig({
	connection, // the postgresConnection the model reads: init and check introspect it
	database, // the store adapter: create-tables makes its tables
	model, // check proves it against the database
	close: () => pool.end(),
});
```

| Command | Does |
| --- | --- |
| `init --tenant org=org_id [--out file] [--force]` | Proposes a model from the database: one source per table with a key, tied to the tenant by its own columns or through a required foreign key; joins from foreign keys; a count, sums of exact and float columns, dimensions of the rest. It lists every table it left out and why, and every source that lets the whole tenant read every row, for you to confirm. |
| `check` | Proves the model against the database: every table and column exists, every key and join target is a unique key the database enforces (so a join can never repeat rows), exact numbers are stored as they say, and time and text columns have the types and collations their dimensions read. Exit code 1 with every problem when it fails. |
| `generate --orm drizzle\|sql\|kysely [--dialect postgres\|sqlite] --out file` | Writes the library's `dd_` tables for your own tool: Drizzle tables with every key and index (for drizzle-kit), the SQL statements, or Kysely types beside the SQL. Commit the file. Before the first release a schema change means making the tables again (see [the store](store.md)); SQLite tables generate today, and a SQLite store comes next. |
| `create-tables` | For a host with no schema tool: makes the `dd_` tables, keys and indexes in one transaction, skipping any that are there. Use this or `generate`, not both. |

The Acme sample has a config: `pnpm --filter example-acme dd check`.
