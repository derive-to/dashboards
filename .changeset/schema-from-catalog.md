---
"@derive-to/dashboards-core": minor
"derive-dashboards": minor
"@derive-to/dashboards-cli": minor
---

`createTables` reads the `dd_` columns from the database's catalog, adds columns with `IF NOT EXISTS` on Postgres, and finishes when another instance makes a table first. A schema field can declare a `default`, and `generate --orm sql --diff` writes only what a database lacks.

Breaking for a custom store: `SchemaDriver` (the adapter's `schema`) needs `columns()`, which lists the `dd_` tables' columns. `CATALOG` from `@derive-to/dashboards-core` holds the query for Postgres and SQLite. `postgresStore` already has it.
