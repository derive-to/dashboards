# Connecting to the app's database

Reuse the client the app already has, so pooling, TLS and credentials stay the app's.

## node-postgres (`pg`)

```ts
import { nodePostgres } from "derive-dashboards";
const { connection, store } = nodePostgres(pool); // the app's Pool
```

`nodePostgres` cancels a running statement when the viewer leaves. This is the best choice
whenever `pg` is installed, even if the app talks to it through an ORM.

## Prisma

Prisma's client runs raw SQL but not the library's read-only transactions well. Add `pg` and
make a small pool from the same `DATABASE_URL` for dashboards:

```ts
import { Pool } from "pg";
export const dashboardsPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
```

Store tables: `npx derive-dashboards generate --orm sql --out prisma/migrations/<timestamp>_dashboards/migration.sql`,
then `prisma migrate dev`. Don't add the `dd_` tables to `schema.prisma`; Prisma does not need
to know them. If `prisma migrate` warns about drift, add them with `prisma db pull` scoped out,
or use `@@ignore` models.

## Drizzle

On node-postgres: pass Drizzle's own pool (`drizzle(pool)` → the same `pool`) to `nodePostgres`.
On postgres.js or Neon: use `postgresConnection` / `postgresStore` with `run` and `transaction`
over the driver (`docs/quick-start.md` shows the shape). Store tables:
`npx derive-dashboards generate --orm drizzle --out src/db/dashboards.ts`, export them from the
schema index, and `drizzle-kit generate`.

## Kysely

`npx derive-dashboards generate --orm kysely --out src/db/dashboards.ts` writes the table types
beside the SQL; connect with `nodePostgres` on the same `pg` pool Kysely uses.

## Not Postgres

MySQL, SQLite or a warehouse: the engine reads Postgres only today. A host can still answer
through a custom data layer (`docs/custom-data-layer.md`); agree on that with the user first.

## The CLI config

`derive-dashboards.config.ts` imports the same pool and the model:

```ts
import { defineConfig } from "derive-dashboards/cli";
import { nodePostgres } from "derive-dashboards";
import { model } from "./dashboards.model";
import { pool } from "./src/db";

const { connection, store } = nodePostgres(pool);
export default defineConfig({ connection, database: store, model, close: () => pool.end() });
```

`init`, `check`, `add dashboards` and `verify` read through it; nothing in it ships in the app.
