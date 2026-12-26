---
name: derive-dashboards
description: Add Derive Dashboards (embedded, editable dashboards over Postgres or DuckDB) to a TypeScript app, or change one that has it. Use when asked to add dashboards, analytics, charts or metrics pages to an app, to describe tables as a model, to mount the dashboards handler, to show or theme a dashboard or its filter bar in React, to let agents query dashboards over MCP, or to upgrade derive-dashboards.
---

# Derive Dashboards

One npm package, `derive-dashboards`, imported by part: `derive-dashboards` (server),
`derive-dashboards/core` (model, types), `derive-dashboards/react`, `derive-dashboards/vue`, `derive-dashboards/recharts`,
`derive-dashboards/charts-react` (native tiles), `derive-dashboards/charts` (plain chart functions) and the `derive-dashboards` CLI. Docs: https://github.com/derive-to/dashboards/tree/main/docs
(start with `quick-start.md`; `llms.txt` at the repo root indexes every page).

## Before you start

Check, and say what you found:
- Identify the analytics connection. Use a reachable Postgres client or a DuckDB instance on the Node server (`docs/duckdb.md`). For another database, use a custom data layer (`docs/custom-data-layer.md`).
- React 18.2 or later (18 or 19) for the UI (the filter bar that `add` copies into the app needs React 19). Next.js: the provider and dashboards render from a `"use client"` file.
- A Vue 3 app (3.5 or later): the same UI through `derive-dashboards/vue`, with `react` and `react-dom` installed and loaded only when a dashboard is shown (`docs/vue.md`). Step 5 is then `<DashboardsProvider :client="client" :viewer-key="user.id"><Dashboard id="default:overview" /></DashboardsProvider>` in a template, with the charts already there.
- How the app knows who is signed in: the handler needs a `viewer(request)` that returns the
  person (with tenant values when the model has tenant keys) or `null`.

## Steps

1. Install: `npm install derive-dashboards` and, for the UI, `react recharts`.
2. Model: `npx derive-dashboards init` proposes `defineModel({...})` from the tables (add
   `--tenant org=org_id` for a multi-tenant app; `--from dbt|cube <path>` imports existing metrics).
   Read what it lists as left out or readable by the whole tenant, and confirm with the user.
   Then `npx derive-dashboards check` must pass.
3. Server: `deriveDashboards({ model, viewer, access, connections: { main: connection },
   dashboards, secret })` with `nodePostgres(pool)` for `connection` and `store`, or `duckdbConnection(instance)` for analytics and a separate store when editing is enabled. Mount
   `dashboards.handler` at `/api/dashboards/*` (one line per framework, like better-auth); on
   Express or plain `node:http`, `app.use("/api/dashboards", nodeHandler(dashboards))` from
   `derive-dashboards/node`. Set
   `secret` (`DASHBOARDS_SECRET`) in production. Editing needs the store's tables:
   `npx derive-dashboards generate --orm drizzle --out db/dashboards.ts` (or `--orm sql`), or
   `npx derive-dashboards create-tables` for an app with no schema tool. Where `viewer` or
   `access.can` reads the database, load it once per request with `perRequest`, and add
   `openingSuite` from `derive-dashboards/testing` to the app's tests: it fails when more tiles ask
   more questions (`docs/quick-start.md`, Loading a dashboard).
4. A dashboard in code: a document of widgets, each with a stored query over the model, on a
   12-column grid, plus `controls` for filters (`docs/filters.md`). Open it as `default:<key>`.
5. UI: import `derive-dashboards/react/theme.css`; `createDashboardsClient<typeof dashboards>()`
   (import the server's type only; `{ onSignedOut }` sends a viewer whose session ended to sign in); `<DashboardsProvider client renderers={RECHARTS_RENDERERS}
   viewerKey={user.id}><Dashboard id="default:overview" /></DashboardsProvider>`. For more kinds
   of chart (area, small multiples, heatmap, funnel, parts bar, density, scatter, slope,
   interval, calendar, chord, loom) and no `recharts` to install, pass `CHARTS_RENDERERS`
   from `derive-dashboards/charts-react` instead and import its `chart.css`
   (`docs/react.md`, Charts). Use `display.against` on category bars, `display.share` on stacked areas, and `display.ownScales` for independent panel scales.
6. `npx derive-dashboards doctor` prints each piece of the setup as `ok` or `fix` with its one
   step: config, model, connection, store tables, `DASHBOARDS_SECRET`, React peers, shadcn base.
   Fix every `fix` line before looking anywhere else.
7. Verify in a browser: the dashboard loads as a signed-in user, a filter changes the tiles, and
   a second tenant sees only its own rows.

## Filters

Every dashboard draws a filter bar from its `controls`; nothing to install. Theme it with CSS
(`--dd-*` and `--dd-fb-*` variables, `.dd-fb-*` classes; the theme is in a cascade layer so the
app's CSS wins). Options go on the dashboard: `<Dashboard filterBar={{ pinned, shortcuts, icons,
renderMark, formatValue }} />`; wrap `FilterBar` and pass it as `components={{ FilterBar }}` only
to replace the bar itself. A filter over tiles of several sources names the same field on each
in the control's `also`. Words: `messages.filterBar`. To own the code in a shadcn
app (Base UI or Radix), `npx derive-dashboards add filter-bar`. An app with its own filter UI
declares a `{ kind: "filters" }` control and sends its filter as that control's pick
(`{ bySource: { source: filter } }`, values only); a widget with `display.keepFilters` takes no
filter pick. `<DashboardsProvider local>` answers picks in the browser from slices
(`docs/react.md#answer-tiles-in-the-browser`); try `local={{ onMismatch }}` on staging first.

## Tiles

A widget's `kind` picks its tile (`number`, `table`, `list`, `line`, `bar`, and with
`CHARTS_RENDERERS` also `area`, `multiples`, `heatmap`, `funnel`, `parts`, `density`,
`scatter`, `slope`, `interval`, `calendar`, `chord`, `loom`) and its `display` sets that
tile's options, each typed (`docs/react.md`, Lists, Numbers and Tables). A number
takes `value`, `secondary` and `full` (which entry is large, a second figure under it, and
the large value in full where a thousand or more is otherwise rounded to whole units); a table
takes `bars`, `heat`, `compact`, `full` (every amount with its cents) and `comparisons`. For example, `comparisons: { Discount:
["shown.coupon", "shown.plan"] }` opens the selected row by coupon, then by plan. Keys match
raw group values exactly. Put free-text fields in the source’s `drill.prefer`. An option
names a query entry by its own id, and a wrong name stops the server with the names it could
be. On a dashboard in code, `display: { ... } satisfies DisplayOf<"table">` has the compiler
check an option's name and type. A drill opens as a modal that grows from its tile, with the
tile at its left; a custom renderer keeps the mark it opened from at full strength by asking
`drill.isOpen?.(row, entry)` (pass it to `<Chart held>`, in a `useCallback`). A custom renderer opens the group with `drill.compareGroups`,
spreads `fitted(props.fit)` on its root element so its tile is as tall as what it draws (pass
`fit` to `<Chart>` for a chart of rows), and formats with `formatCell(cell, column, props)` so
times are written in the dashboard's zone (`props.timeZone`). A filter bar of your own reads
the dashboard's dates from `span` and calls `useSaysDates()`. A host can catch `DashboardDocumentError` to read startup validation issues. Every tile with rows has a CSV button;
`<DashboardsProvider csv={false}>` leaves it out, and `downloadCsv(title, csvOf(answer, messages))`
saves the same file from a button of your own.

Your own rows, not the model: `timeBuckets(start, { grain, count, rows, at, series })` from
`derive-dashboards/charts` makes the `TimeTable` a `lineChart` or `columnChart` draws (`docs/react.md`, Charts).
`PartsTile` draws `partsChart` for the parts of one whole. Four standalone charts have no tile: `treemapChart` (parts sized by area),
`stackChart` (bars split into the same parts; `stackOf(rows)` makes its data from long rows of
row, part and value), `flowChart` (a quantity stage by stage) and `swarmChart` (every point of a
spread as a dot). Make a measure with `measure(label, { additive: false })` for an average or a
rate, so it is never stacked or summed. Their data takes only the keys it reads: any other is
refused with the key it most likely meant. In a renderer of your own, `answerRows` (a parts chart,
a treemap), `answerStack`, `answerFlow` and `answerSwarm` from `derive-dashboards/charts-react`
read a tile's answer as the kind's data and measure, with `rowAt(stop, item)` back to the
answer's row for drill; `answerRows` draws one value of several and names the rest in `unused`
(`value: "m2"` draws another); `measureOf` makes a measure from a column
([Parts, stacks, treemaps, flows and swarms](https://github.com/derive-to/dashboards/blob/main/docs/react.md#parts-stacks-treemaps-flows-and-swarms)).
Server rendering: pass a dashboard and its first tab's tile answers read on the server
(`dashboards.api.getDashboard`, `dashboards.api.tile`) to `<DashboardsProvider dashboards={{ id:
read }} tiles={{ id: answers }}>` and its tiles are drawn in the HTML, then hydrate with no refetch.
In an app drawn in the browser, `fetch` `/dashboards/open` in the page's head and pass the response as
`<DashboardsProvider opening={response}>`: the data is on its way before the code has loaded.

## Agents

Two MCP tools let an agent ask questions and edit as itself: `docs/mcp.md`.

## Do not

- Do not import server code into the client bundle; import its type only.
- Do not bypass `viewer` or `access` to make a dashboard load; a refusal names the reason.
- Do not edit `dd_` tables by hand; use the store, `generate` or `create-tables`.
- Do not hand-write SQL for tiles; tiles are queries over the model, checked by the server.

## Upgrading

Read the changelog for the new version (`node_modules/derive-dashboards/CHANGELOG.md`). Regenerate the store schema (`generate --orm … --out …`) and apply it with your migration tool, or run `create-tables`, which adds what a newer release needs.
An owned filter-bar copy: commit, `npx derive-dashboards add filter-bar --overwrite`, then put
the app's own changes back from `git diff`.
