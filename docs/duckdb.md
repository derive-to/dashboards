# DuckDB

Install the Node driver alongside Derive Dashboards.

```sh
pnpm add derive-dashboards @duckdb/node-api@2.0.1-r.1
```

Open the existing analytics database once on your server. Each source whose model says `in: "main"` reads from the connection named `main`.

```ts
import { DuckDBInstance } from "@duckdb/node-api";
import { deriveDashboards, duckdbConnection } from "derive-dashboards";

const instance = await DuckDBInstance.create("analytics.duckdb", {
  access_mode: "READ_ONLY",
});
export const connection = duckdbConnection(instance);
export const dashboards = deriveDashboards({
  model,
  viewer,
  access,
  connections: { main: connection },
});
```

The host owns the instance and closes it with `instance.closeSync()` at shutdown. Each query uses a dedicated connection and a read-only snapshot. A request abort or deadline interrupts its native query. Pass `{ concurrency: 4 }` as the second argument to bound active sessions across requests.

## Model and schema checks

Export the same connection from your CLI config.

```ts
import { defineConfig } from "derive-dashboards/cli";
import { connection } from "./analytics";

export default defineConfig({ connection, model });
```

Run `derive-dashboards init` to propose a model and `derive-dashboards check` to validate it. The default schema is `main`. To use another, pass `{ schema: "reporting" }` to `duckdbConnection`. A source can also set its own `schema`. The catalog reads tables, views, primary and unique constraints, foreign keys, checks and decimal precision in the current database. For a view, declare a key that uniquely identifies each row and mark it `unproven: true` once you have verified that property. For Parquet, give the model source a trusted SQL statement such as `sql: "SELECT * FROM read_parquet('data/sales.parquet')"` and declare its unique row key. The CLI describes the projected columns, including decimal precision and scale.

Declare money stored as `DECIMAL(18,2)` with `numeric: { stored: "decimal", scale: 2 }`. Integer cents use `{ stored: "minor_units", scale: 2 }`. Both return decimal text at the model's scale.

Code-defined dashboards need only the query connection. To save user edits, drafts and versions, configure the dashboard [store](store.md) separately.
