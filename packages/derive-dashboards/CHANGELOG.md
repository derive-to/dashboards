# derive-dashboards

## 0.1.0

The first release: open-source embedded dashboards for your product, in one package.

- **Server** (`derive-dashboards`): `deriveDashboards(options)`, a fetch handler for every
  endpoint, with a Postgres source and store for any driver (`nodePostgres(pool)` for
  node-postgres), the result cache and `createTables`.
- **Model and engine** (`derive-dashboards/core`): `defineModel` with typed member ids;
  tenancy and row rules, opt-in and checked twice before any SQL runs; the Postgres engine,
  your own SQL per source, or your own data layer (`customSource`) with a conformance kit.
  `viewer()` is typed from the model (`ViewerFor<typeof model>`): with tenant keys, a viewer
  without a value for each does not compile.
  The rows behind an answer page by keyset: `/dashboards/records` and `/query/records` take
  `after` (the `next` cursor of the page before), and a custom layer's `records` read gets
  `after` and answers each row's place in the order.
- **React** (`derive-dashboards/react`, `/recharts`): a dashboard with filters, the widget
  builder, editing in a personal draft with undo, review before publish, version history,
  share links, and agents that edit and publish as themselves.
- **Agents** (`derive-dashboards/mcp`): two tools for the MCP server you already run,
  `dashboards_query` (read only: ask, the rows behind an answer, dashboards read out) and
  `dashboards_api` (every endpoint, edits to the agent's own draft), each call as its person.
- **CLI** (`npx derive-dashboards`): `init` proposes a model from your tables, `check` proves
  it against the database, `generate` writes the library's tables for your schema tool.
  - `init --from dbt|cube <path>` imports a model already defined in dbt's semantic layer
    (`semantic_manifest.json`) or Cube's YAML, with exact storage from your database, and names
    everything it cannot express.

`react` and `recharts` are optional peer dependencies, needed only for those parts. Start with
the [quick start](https://github.com/derive-to/dashboards/blob/main/docs/quick-start.md).
