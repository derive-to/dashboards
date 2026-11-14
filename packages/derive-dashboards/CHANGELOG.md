# derive-dashboards

## 0.1.1

### Changes

- Drill-in ships off: a server turns it on with `drill: true`. Off, answers carry nothing to drill and the drill endpoints refuse with `DRILL_DENIED`. It turns on by default once its open fixes land.
- 52c9a10: Drill-in: a click on a bar, a point, a table row or a number opens what is behind it (broken down by another field, over time, or as its items, each a link into the host app), in the side panel, for people and through `dashboards_query` for agents. See React → Drill-in and Concepts → Drill-in.
  
  A `list` widget: each row an avatar, a title, a subtitle and one number, linked into the host app by `display.href`. Any widget's `display.empty` names its own empty state. `DashboardList` puts the built-in (`default:`) dashboards under "Built in", above the ones made in the app. The optional `vitest` peer accepts 4 as well as 5.
  
  Drill items carry their `link` when the server has `itemLinks`, so a browser client opens them with no copy of the templates.
  
  A number tile shows its query's calc (a share, a rate) when it has one, rather than the first measure the calc divides.
  
  A list's `display` names the widget query's own entries; it maps them to the answer's columns. A line or bar chart's `display.colors` colors a series by its label.

- Charts: the default series palette is checked for color-blind separation in light and dark (blue, orange, aqua, yellow, magenta, green); legend words wear the text color, not the series hue; stacked segments have a gap; bars are at most 56px wide.

### Fixes

- aa44058: Fixes from the four reviews of 0.1.0.
  
  - Records cursors are sealed (AES-GCM) and bound to the viewer's tenant and the query, so a cursor shows no row value and a forged or altered one is refused (`CURSOR_INVALID`). An optional `secret` shares the key across instances; without it each process has its own, and the rows panel starts again from the first page when a cursor no longer opens.
  - `defineModel` names an unknown measure or dimension kind, merge, percentile, time storage or a missing field (`MODEL_SHAPE`) instead of passing it or crashing.
  - MCP: `addDashboardTools`'s `viewer` is typed from the server's model; the query tool refuses fields it does not take; an engine refusal keeps its code, and anything unexpected reaches the model as `INTERNAL` while `onError` gets the error. The docs show one call per `op` and bind the viewer in host code for code mode.
  - `init --from dbt` reads manifests that leave out `filter`, and a manifest it cannot read names each problem's path.
  - Tiles that failed because the connection dropped keep their last answer, say so quietly, and ask again when the browser is back online, on focus and every 15 seconds. The review says "Can't reach the server" offline. The desktop edit bar stays in view. Remove moves focus to the next tile's Edit and says what was removed. A refused change says what it was. The Discard question is read out. The rows panel says how many rows show.
  - Version documents are kept in memory once read; a drafts index serves the dashboard list.
  - The package publishes `dist` only, needs Node 22.18 or later, and ships a type declaration for `react/theme.css`.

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
