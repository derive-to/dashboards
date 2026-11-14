# The CLI

The `derive-dashboards` package installs a `derive-dashboards` command
(`npx derive-dashboards`), and `derive-dashboards/cli` exports `defineConfig` for its config. It reads
`derive-dashboards.config.ts` from the current folder, loaded the way your app is: imports
without an extension, enums and your tsconfig's path aliases all work, so it can import the
model and the pool your server uses.

```ts
import { defineConfig } from "derive-dashboards/cli";
import { nodePostgres } from "derive-dashboards";

const { connection, store } = nodePostgres(pool);

export default defineConfig({
	connection, // the connection the model reads: init and check introspect it
	database: store, // the store: create-tables makes its tables
	model, // check proves it against the database
	close: () => pool.end(),
});
```

A model that reads more than one connection gives them by the name its sources use in `in`:
`connections: { main: connection, warehouse: customSource({ ... }) }`. `check` checks each
connection's sources against it, and leaves a custom source to `check --conformance`; a value
that is neither (a raw pool, say) is refused by name.

| Command | Does |
| --- | --- |
| `init [--tenant org=org_id] [--out file] [--force]` | Proposes a model from the database: one source per table with a key; with `--tenant`, each tied to the tenant by its own columns or through a required foreign key (without it, an app of one tenant: no tenant or policy anywhere); joins from foreign keys; a count, sums of exact and float columns, dimensions of the rest. It lists every table it left out and why, and every source that lets the whole tenant read every row, for you to confirm. |
| `check` | Proves the model against the database: every table and column exists, every key and join target is a unique key the database enforces (so a join can never repeat rows), exact numbers are stored as they say, and time and text columns have the types and collations their dimensions read. Exit code 1 with every problem when it fails. |
| `check --conformance <module>` | Runs the conformance kit against a custom data layer: the module exports `source` (a `customSource`) and `load(dataset)`, which fills a scratch copy of its store with the kit's rows. Every case is compared with the oracle; exit code 1 with each case that differs and both answers. Needs no config. See [A custom data layer](custom-data-layer.md). |
| `generate --orm drizzle\|sql\|kysely [--dialect postgres\|sqlite] --out file` | Writes the library's `dd_` tables for your own tool: Drizzle tables with every key and index (for drizzle-kit), the SQL statements, or Kysely types beside the SQL. Commit the file and regenerate after upgrading: a release only adds tables, and columns that are nullable or have a default. With `--orm sql --diff`, it reads the config's `database` and writes only the statements that database lacks, for a SQL migration. SQLite tables generate today; a SQLite store comes next. |
| `create-tables` | For a host with no schema tool: makes the `dd_` tables, keys and indexes that are missing, and adds to older tables the columns a newer release added. Safe on every deploy. Use this or `generate`, not both. |

The Acme sample has a config: `pnpm --filter example-acme dd check`.
