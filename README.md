# Derive Dashboards

Open-source embedded dashboards for your product. Built by [Derive](https://derive.to).

You describe your data once, as a model in code. Your users then build, filter and share
dashboards inside your app, and every query runs under your access rules: your tenants and
row rules when you have them, nothing extra when you do not.

> **Status: early (0.x).** On Postgres, dashboards
> defined in code, filters, drill-in (a click on a bar, a point, a row or a number opens what is
> behind it: broken down, over time, or as its items, each a link into your app), the widget builder and editing a
> dashboard (a draft per person, drag and resize, undo and redo, review before publish, merging
> over someone else's version), new dashboards, version history with in-place preview and
> Restore, shareable links, and agents that edit and publish as themselves work end to
> end in the Acme sample, with a client typed from the server. The UI is optional: every flow
> is an endpoint first. Archiving and SQLite come next.

## Install

```bash
npm install derive-dashboards
```

One package. The React UI needs `react`, and the Recharts line and bar tiles need `recharts`:
install them only if you use those parts. A Vue 3 app shows the same dashboards through
`derive-dashboards/vue` ([Vue](docs/vue.md)), which needs `react` and `react-dom` installed and
loads them only when a dashboard is shown. The package's own charts need nothing more. The `derive-dashboards` command (`npx derive-dashboards init`)
comes with it.

Follow the [Postgres quick start](docs/quick-start.md) or [connect a DuckDB file](docs/duckdb.md). To have a coding agent add dashboards to your app end to end, investigating your access rules and proving no customer sees another's data: `npx skills add derive-to/dashboards --skill add-dashboards`. For the library's API alone: `npx skills add derive-to/dashboards --skill derive-dashboards`. [llms.txt](llms.txt) indexes every page, and ships in the package as `derive-dashboards/llms.txt`.

## What is here today

Postgres and DuckDB can both serve dashboard queries. The Acme Tasks sample (`examples/acme`) uses Postgres for queries and for saving edits. The [DuckDB guide](docs/duckdb.md#numeric-and-text-columns) covers exact money, nonfinite record values and query performance on non-ASCII text.

| Import | Holds |
| --- | --- |
| `derive-dashboards/core` | No I/O and no framework. The model (`defineModel`, `validateModel`), typed member ids, filters and queries, the access kernel (`effectiveFilter`), composition, the oracle every engine must match, the Postgres and DuckDB query engine (`/engine`), the document and its schema (`/schema`), and the store's tables as data. |
| `derive-dashboards/core/schema` | The Zod schemas of what crosses the wire: the document (`parseDocument`), a query (`parseWireQuery`), edit commands, drill state, the server's options, and the JSON Schemas of the agent tools (`toolSchemas`). |
| `derive-dashboards/core/oracle` | `evaluate`: the reference answer to a query over rows held in memory, which every engine must match; `OracleError` when it refuses. |
| `derive-dashboards/core/engine` | The Postgres and DuckDB query engine: `runQuery` and `readQuery`, `readRecords`, `sqlReader` and `customReader` for your own data layer, and `assertPlan`, which refuses a plan missing a tenant, policy or lock filter. |
| `derive-dashboards/core/local` | Local answers: a tab's tiles answered in the browser from slices the server read once (`planLocal`, `localTile`, `localModel`), loaded by `DashboardsProvider`'s `local` only when it is on. See [React](docs/react.md#answer-tiles-in-the-browser). |
| `derive-dashboards/core/conformance` | The conformance kit for a custom data layer: `checkConformance`, which compares every case with the oracle, its dataset (`DATASET`, `tablesOf`), `memorySource`, and the readers of stored values. See [A custom data layer](docs/custom-data-layer.md). |
| `derive-dashboards/kinds` | `defineKind`, for a widget of your own, and `kitKinds`, the library's: small, and shared by the server and the page. See [A widget of your own](docs/react.md#a-widget-of-your-own). |
| `derive-dashboards` | `deriveDashboards(options)`: a fetch handler for every endpoint, query connections for Postgres and DuckDB, a Postgres dashboard store, the result cache, the query log and `createTables`. |
| `derive-dashboards/node` | `nodeHandler(dashboards)`: the handler for Express and `node:http`, whose requests are not fetch's. It reuses a body a parser already read, streams tiles as they finish, and ignores forwarded headers unless told to trust them (`trustProxy`). `nodeRequest(request)` is the Node request behind a fetch `Request`, for a `viewer` that reads `req.user`. |
| `derive-dashboards/testing` | `openingSuite`: one test that keeps a dashboard to one opening however many tiles it has. `adapterSuite`: the contract suite a store adapter must pass. Both run under vitest. |
| `derive-dashboards/react` | `Dashboard` with edit mode (Edit, + Add widget, drag and resize, a change count with undo and redo, review before publish, History with in-place preview, Share), `DashboardList` with + New dashboard, `useDraft` and `useReview` for your own edit and review UI, the filter bar (`FilterBar`, with chips, a Filter menu, a phone sheet and `filterRules` for your own), `Tile`, the built-in tiles (`NumberTile`, `TableTile` with a viewer's sort, bars and shading), a tile's answer as CSV (`downloadCsv`, `csvOf`, `exportRows`), drill-in (`DrillPanel`, `DashboardTile`, `useDrill`, and `toSeries` and `rowAt` for any chart kit), the widget builder (`WidgetBuilder`, `useBuilder`), `Explore` (a page to ask a new question on, the question as one sentence over its answer, and to keep the chart from: Add to dashboard, Copy link, and Explore and Save to tile on a dashboard's tiles) and `theme.css`. |
| `derive-dashboards/vue` | The dashboards in a Vue 3 app: `DashboardsProvider`, `Dashboard`, `DashboardList` and `Explore` as Vue components with the React ones' props (callbacks as listeners, `@view-change`), `navigate` for your router, and the client. They draw the React dashboards in an element of your page and load React when the first is shown. See [Vue](docs/vue.md). |
| `derive-dashboards/recharts` | Line and bar tiles, drawn with Recharts, each mark a drill (install `recharts` to use them; any other chart library plugs into `renderers`). |
| `derive-dashboards/charts-react` | The package's own charts as tiles (`CHARTS_RENDERERS`): line, bar, area, small multiples, heatmap and funnel, each with a tooltip, keyboard steps, a table for screen readers and drill, and `Chart` to draw one yourself (`answerRows`, `answerStack`, `answerFlow`, `answerSwarm` and `measureOf` read a tile's answer for a parts chart, a treemap, a stack, a flow or a swarm of your own). Include `chart.css`. |
| `derive-dashboards/charts` | The charts as plain functions, with no React: data in, a picture out as SVG (`lineChart`, `barChart`, `areaChart`, `gridChart`, `funnelChart`, `partsChart`, `stackChart`, `treemapChart`, `flowChart`, `swarmChart` and more, and `renderSvg`). |
| `derive-dashboards/mcp` | Two tools for the MCP server you already run (`addDashboardTools`): `dashboards_query` to ask and read, `dashboards_api` for everything else. See [MCP](docs/mcp.md). |
| `derive-dashboards/page` | Data pages: `<dd-chart>` and `<dd-value>` in a plain HTML report, drawn from answers stored in the page with no request to the endpoint (`page.global.js` is the whole script in one file). `derive-dashboards/page/fill` has `checkPage` and `fillPage`, which ask your endpoint and write the answers in, and `answerPage` for a live page, which asks as it opens. `derive-dashboards/page/open-artifact` keeps such reports in your own admin with [open-artifact](https://www.npmjs.com/package/@aniraga/open-artifact-server): comments, versions, access by role. See [Data pages](docs/pages.md). |
| `derive-dashboards/cli` | `defineConfig` for `derive-dashboards.config.ts`; the `derive-dashboards` command runs `init`, `doctor`, `check`, `generate`, `create-tables` and `page check` / `page fill`. |

A [widget of your own](docs/react.md#a-widget-of-your-own) is defined once (`defineKind`), checked on the server, and drawn by your component from as many queries as it names; [four small apps](examples/widgets/README.md) each make one. Try the [Daily vs Free Play comparison](examples/cutback/README.md) locally. The query editor, drill actions and CSV cover the main answer.

Tenancy and row policy are opt-in. An app of one tenant leaves them out; once the model has
tenant keys, every source must say how it is tied to them. A viewer who can read no row of a
tile's source gets "no access", never zeros.

Start with the [quick start](docs/quick-start.md) or [connect DuckDB](docs/duckdb.md), then [concepts](docs/concepts.md),
[filters](docs/filters.md) (the built-in filter bar, how to theme it, and `npx derive-dashboards add filter-bar` to own its code),
[endpoints](docs/endpoints.md), [the store](docs/store.md), [the CLI](docs/cli.md) and
[data pages](docs/pages.md) (reports whose charts are real answers, filled by a command). To run
your own data layer (ClickHouse, an API, your own SQL), see
[a custom data layer](docs/custom-data-layer.md). The
[behaviour inventory](docs/behaviour-inventory.md) lists every behaviour the first release
must cover.

## How correctness is checked

Strongest first. [AGENTS.md](AGENTS.md) has the rules.

1. **Types** make wrong states impossible to write.
2. **Proofs** (`specs`, checked by `packages/core/proofs`): TLA+ specs of the filter
   operators, the access rules (tenancy, row policy, locks, plugins can only narrow), the
   document and publishing, checked by a model checker. The TypeScript is compared with the
   specs case by case, and publishing is checked under every interleaving of retries, lost
   replies and concurrent authors.
3. **Laws** (`packages/core/laws`): equations checked on every combination of a small world
   of values, or on generated inputs. Postgres must give the oracle's answer on generated
   queries and on every clock change in the test zones.
4. **Hand-worked cases** (`packages/core/conformance`): each answer worked out by hand in a
   comment, run on the oracle and on Postgres.
5. **The sample** (`examples/acme`): its tiles equal SQL written by hand, no tile, row or value
   changes when rows a viewer cannot see change, and library overhead stays under 1 ms per
   tile at p95.
6. **Example tests**: one case per validation rule, endpoint and adapter.

Say “run benchmarks” or use `/benchmarks pr <n>` for engineering, developer experience, UX,
performance, spec and generality. Request Security Audit separately. See the [guide](docs/audits/README.md).

Dates and time zones use TC39 Temporal with the IANA zone database: buckets, ranges and
comparisons are checked in nine zones chosen for their daylight-saving and offset quirks, and
on hand-worked New York clock-change days.

Case-insensitive text uses Unicode 16 simple case folding, generated from the Unicode data
in `data/unicode/` and checked in CI.

## Develop

```bash
pnpm install
```

```bash
pnpm check
```

## License

MIT
