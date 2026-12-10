# DuckDB

Install the native driver in the Node.js app that serves your dashboards.

```sh
pnpm add derive-dashboards @duckdb/node-api@2.0.1-r.1
```

## Open the analytics database

Create one instance per server process. This example opens an existing file. Choose the path to your database.

```ts
// analytics.ts
import { DuckDBInstance } from "@duckdb/node-api";
import { duckdbConnection } from "derive-dashboards";

export const instance = await DuckDBInstance.create("analytics.duckdb", {
  access_mode: "READ_ONLY",
});
export const connection = duckdbConnection(instance);
```

The connection reads the `main` schema by default. For tables in another schema, use `duckdbConnection(instance, { schema: "reporting" })`. To limit active sessions across requests, add `concurrency: 4` to the same options object. Each read session gets a dedicated connection and a read-only snapshot. A request abort or deadline interrupts its running query. Call `instance.closeSync()` when the server shuts down.

## Generate and check a model

Start with the connection in your CLI config.

```ts
// derive-dashboards.config.ts
import { defineConfig } from "derive-dashboards/cli";
import { connection, instance } from "./analytics";

export default defineConfig({ connection, close: async () => instance.closeSync() });
```

For a database where `org_id` identifies a tenant, generate a model with:

```sh
pnpm exec derive-dashboards init --tenant org=org_id --out model.ts
```

Review the proposed sources, keys and access policies. Import `{ model }` from `"./model"` in the CLI config, add `model` to `defineConfig({ connection, model, close: async () => instance.closeSync() })`, then run `pnpm exec derive-dashboards check`.

The catalog reads tables, views, primary and unique constraints, foreign keys, checks and decimal precision in the current database. A source can set its own `schema`. For a view, declare a key that uniquely identifies each row and mark it `unproven: true` once you have verified that property. For Parquet, use trusted source SQL such as `sql: "SELECT * FROM read_parquet('data/sales.parquet')"` and declare its unique row key. The CLI describes the projected columns, including decimal precision and scale.

For money stored as `DECIMAL(18,2)`, use `numeric: { stored: "decimal", scale: 2 }`. Integer cents use `{ stored: "minor_units", scale: 2 }`. Both return decimal text at the model's scale.

## Connect the server

Use the connection with your app's viewer and access callbacks. Sources with `in: "main"` read the connection registered as `main`, regardless of the DuckDB schema name.

```ts
import { deriveDashboards } from "derive-dashboards";
import { connection } from "./analytics";
import { model } from "./model";
import { viewer, access } from "./access";

export const dashboards = deriveDashboards({
  model, viewer, access,
  connections: { main: connection },
  secret: process.env.DASHBOARDS_SECRET,
});
```

Set `DASHBOARDS_SECRET` to a stable secret in production for drill links and cursors. Code-defined dashboards need only the query connection. To save user edits, drafts and versions, configure the dashboard [store](store.md) separately. The [quick start](quick-start.md) shows how to mount the handler and display a dashboard.
