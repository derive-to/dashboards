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
	dashboards: STARTERS, // check runs every tile of each once
	close: () => pool.end(),
});
```

A model that reads more than one connection gives them by the name its sources use in `in`:
`connections: { main: connection, warehouse: customSource({ ... }) }`. `check` checks each
connection's sources against it, and leaves a custom source to `check --conformance`; a value
that is neither (a raw pool, say) is refused by name.

| Command | Does |
| --- | --- |
| `scan [--json]` | Names what the app is built on (framework, auth library, ORM, database drivers, package manager, React, shadcn) and, when the config connects, ranks how the data splits into tenants: each table others point at, the column they name it by, and how many tables `init` would tie to it. A person table (`user`, `member`) is listed as people, never a tenant. Ends with the steps left, in order. |
| `init --tenant auto [--out file] [--force]` | `init` with the tenant `scan` is sure of: the one tenant-named table (organization, team, workspace, account, tenant, company) that ties the most tables, when no other ties as many. It says which it took. Otherwise it lists every candidate as a `--tenant` flag and stops (exit 2); with no candidate, an app of one tenant. |
| `add dashboards [--sources a,b] [--out dashboards.starters.ts] [--force]` | Writes starter dashboards from the config's model, one per source: those `--sources` names (the tables the product is about), else three it picks, facts with a time and measures first: each measure's total against the period before, a weekly trend, bars by booleans and by text fields with 2 to 30 values (counted in the database), and the top rows of a joined source by its title. Every tile is run once against the database first; nothing is written if one fails. |
| `verify` | Reads the app's data through the library as its two biggest tenants and as one with no rows (each with every role and attribute the model's policies name, so a policy source is read as fully as anyone may), and compares every source with a count written by hand along its way to the tenant. A source with no policy or `where` of its own must read exactly its tenant's rows; one with them, no more. A source with two ways to the tenant (its own column and a join) must count the same rows both ways. Read-only; exit 1 on any difference, or with fewer than two tenants. |
| `init [--tenant org=org_id] [--only a,b] [--exclude a,b] [--out file] [--force]` | (`--only` and `--exclude` pick the tables. The sign-in library's own tables are always left out, columns named like secrets are hidden, a measure named like a dimension is renamed, a wide numeric is summed as a float, and notes that repeat for many tables are folded into one line.) |
| `init [--tenant org=org_id] [--out file] [--force]` | Proposes a model from the database: one source per table with a key; with `--tenant`, each tied to the tenant by its own columns or through a required foreign key (without it, an app of one tenant: no tenant or policy anywhere); joins from foreign keys; a count, sums of exact and float columns, dimensions of the rest. It lists every table it left out and why, and every source that lets the whole tenant read every row, for you to confirm. |
| `init --from dbt\|cube <path> [--tenant org=org_id] [--out file] [--force]` | Imports a model you already defined in dbt or Cube, instead of rewriting it. See [Importing from dbt or Cube](#importing-from-dbt-or-cube). |
| `doctor` | Looks over a setup and prints each piece as `ok` or `fix` with the one step that fixes it: the config loads, its model is valid, its connection answers (it reads the catalog) and its store has every `dd_` table and column (or the database's own reason it could not read them), `DASHBOARDS_SECRET` is set and long enough, react, react-dom and recharts are at the majors the React parts are built for (an older or newer major is flagged), a shadcn app is on Radix or Base UI, and a Tailwind stylesheet named in components.json names the layer order. It does not check where the handler is mounted or the React provider: open the app, where a wrong mount says `NO_HANDLER` and a page from another origin names `trustedOrigins`. It only reads; exit code 1 when something needs fixing. |
| `check` | Proves the model against the database: every table and column exists, every key and join target is a unique key the database enforces (so a join can never repeat rows), exact numbers are stored as they say, and time and text columns have the types and collations their dimensions read. Exit code 1 with every problem when it fails. It also prints each source's Items columns (`records.columns`, or the default it picks). |
| `check --conformance <module>` | Runs the conformance kit against a custom data layer: the module exports `source` (a `customSource`) and `load(dataset)`, which fills a scratch copy of its store with the kit's rows. Every case is compared with the oracle; exit code 1 with each case that differs and both answers. Needs no config. See [A custom data layer](custom-data-layer.md). |
| `generate --orm drizzle\|sql\|kysely [--dialect postgres\|sqlite] --out file` | Writes the library's `dd_` tables for your own tool: Drizzle tables with every key and index (for drizzle-kit), the SQL statements, or Kysely types beside the SQL. Commit the file and regenerate after upgrading: a release only adds tables, and columns that are nullable or have a default. With `--orm sql --diff`, it reads the config's `database` and writes only the statements that database lacks, for a SQL migration. SQLite tables generate today; a SQLite store comes next. |
| `create-tables` | For a host with no schema tool: makes the `dd_` tables, keys and indexes that are missing, and adds to older tables the columns a newer release added. Safe on every deploy. Use this or `generate`, not both. |

The Acme sample has a config: `pnpm --filter example-acme dd check`.

## Importing from dbt or Cube

A host that already defines its metrics in dbt's semantic layer or in Cube imports them:

```sh
npx derive-dashboards init --from dbt target/semantic_manifest.json --tenant org=org_id
npx derive-dashboards init --from cube model/ --tenant org=org_id
```

- **dbt** reads MetricFlow's compiled `target/semantic_manifest.json` (run `dbt parse` first),
  or the project folder holding it. dbt's YAML is not read.
- **Cube** reads YAML data model files (`cubes:`): one file, or every `.yml` and `.yaml` file in
  a folder. JavaScript models are named and skipped; convert them to YAML.

It writes the same module `init` does, with member names kept as dbt or Cube has them:

| From | Becomes |
| --- | --- |
| A semantic model, or a cube | A source: its table (`node_relation`, `sql_table`), or a cube's own `sql`. Its key is the primary entity, or the `primary_key` dimensions. |
| Measures: count, count distinct, sum, min, max, average, median and continuous percentiles (p50, p75, p90, p95, p99) | Measures of the same kind. A dbt `sum` of `1` is a count. dbt's measures are named by the simple metrics that read them. |
| A ratio metric of two simple metrics of one semantic model | A `ratio` measure. |
| Categorical (string, number, boolean) and time dimensions on a column | Dimensions; the database's column type decides string, number or boolean. |
| A foreign entity matching another model's primary entity; a Cube `many_to_one` or `one_to_one` join on equal columns | A join. |

Exact storage comes from the database. With a connection in the config, the import reads each
column's type: `numeric(p, s)` sums exactly at its scale, integers exactly, floats as floats,
and time columns get the storage they have. A cube's own `sql` is described the same way, but a
query's result carries no numeric precision, so its sums are floats, named for you to cast. With
no config, numbers are read as floats and times as `timestamptz`, and a note on each source asks
you to confirm. `--tenant` ties sources to the tenant as `init` does; without it, an app of one
tenant.

Everything the model cannot express is named, never dropped: derived, cumulative and conversion
metrics, ratios across semantic models, metrics and measures with filters, semi-additive
measures, SQL expressions in place of a column, Cube `number` measures, rolling windows, case,
geo and subquery dimensions, segments, pre-aggregations, views, `one_to_many` joins, and dbt's
saved queries. Each is printed and kept in the module's comment, with what to do instead (most
become a formula on a tile).

The model is validated before it is written; if it is not valid, nothing is written and every
problem is printed. With a connection, the written model is then checked against the database,
as `check` does.
