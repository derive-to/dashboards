# Quick start

> **Status: early (0.x).** Every step below works today on Postgres, and the Acme sample
> (`examples/acme`) runs all of them, with editing, review, history, links and agents.
> For analytics in DuckDB, follow the [DuckDB setup](duckdb.md) and use its connection when mounting the handler.

```bash
npm install derive-dashboards
npm install react recharts   # only for the React UI and its line and bar charts
```

One package, imported by part: `derive-dashboards` (the server), `derive-dashboards/core` (the
model), `derive-dashboards/react` and `derive-dashboards/recharts` (the UI), and the
`derive-dashboards` command (`npx derive-dashboards init`).

## 1. Describe your data

A model lists your tables as sources, with their measures and dimensions. This is all an app
with one tenant needs (`derive-dashboards init` writes one like it from your tables):

```ts
import { defineModel } from "derive-dashboards/core";

export const model = defineModel({
	version: 1,
	sources: {
		order: {
			table: "orders",
			in: "main",
			key: ["id"],
			time: "createdAt",
			measures: {
				count: { kind: "count", merge: "sum" },
				revenue: {
					kind: "sum",
					of: "amount_cents",
					numeric: { scale: 2, stored: "minor_units" },
					merge: "sum",
				},
			},
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
		},
	},
});
```

`defineModel` checks the model when it runs and throws one error that lists every problem
with its path and code, for example `sources.order.policy: There is no policy named "owners". [POLICY_UNKNOWN]`

A field the model check does not know is one of those problems, so a misspelling is never read
as a field left out: `sources.order.polcy: "polcy" is not a field of a source. Did you mean "policy"? [MODEL_FIELD_UNKNOWN]`,
followed by the fields a source does have.

### Many tenants, and who reads which rows

Both are opt-in. For an app of many tenants, name the tenant keys on the model and say on each
source how its rows are tied to one; once the model has tenant keys, a source that does not say
is a model error, and a viewer without a tenant value is refused. A `policy` says which rows a
person may read; left out, every signed-in person reads every row.

```ts
export const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] }, // every viewer then carries { org: "..." }
	policies: {
		owners: { rules: [{ when: { roles: ["owner"] }, allow: "all" }] },
		mine: { rules: [{ allow: { column: "rep_id", op: "equals", viewer: "id" } }] },
	},
	sources: {
		order: {
			// ...as above, plus:
			tenant: { columns: { org: "org_id" } },
			policy: "owners",
		},
	},
});
```

`viewer()` is typed from the model: once it has tenant keys, a viewer without a value for each
does not compile. Annotate your own session helper with `ViewerFor<typeof model>` (from
`derive-dashboards/core`) to get the same check there.

[Concepts](concepts.md#tenancy-and-row-policies) has the rest: a tenant through a parent row,
shared reference data, and rules by role or attribute.

## 2. Get typed ids

Member ids come from the model, so a typo does not compile:

```ts
import type { MemberId } from "derive-dashboards/core";

type Member = MemberId<typeof model>;
const ok: Member = "order.revenue";
// @ts-expect-error "revenu" is not a member
const typo: Member = "order.revenu";
```

## 3. A dashboard in code

A dashboard is a document: its widgets, each with a stored query over the model, and where
each sits on a 12-column grid. What has one obvious default may be left out: `specVersion`,
`controls` (none), `scope` (none), `tabs` (one, its widgets placed in order) and a relative
range's `includeCurrent` (false). A relative range starts where its first unit does: the last
hour, from the hour. With `rolling: true` it counts back from now. One with a single number:

```ts
import { defineDashboard } from "derive-dashboards/core";
import { model } from "./model";

export const overview = defineDashboard(model, {
	meta: { title: "Overview" },
	widgets: {
		revenue: {
			kind: "number",
			title: "Revenue",
			queries: {
				main: { kind: "aggregate", source: "order", measures: [{ id: "r", measure: "order.revenue" }] },
			},
		},
	},
});
```

`defineDashboard` types the document by the model: a source, measure or dimension the model
lacks, a lock or filter member it lacks, a query time that is not a time dimension, a layout
entry for a widget the document does not have, or a widget kind no renderer draws, does not
compile. (`CodeDashboard<typeof model>["document"]`
is the same type, for a document you annotate instead.) A [widget of your own](react.md#a-widget-of-your-own)
goes in `kinds`, on `deriveDashboards` and as `defineDashboard`'s third argument
(`defineDashboard(model, document, { kinds: [gauge] })`), or by name in `widgetKinds` where it has
only a renderer; any other kind stops the
server at start, naming the kinds there are, rather than drawing as a table. Name your own kind
something the library does not draw (`LIBRARY_WIDGET_KINDS` lists its kinds): one of the same
name is read as the library's.

A query in a dashboard names its measures and dimensions with any ids (`"r"` here); a free
query from the builder or `/query/run` names them by position: `m1`, `m2`… `d1`, `d2`… `c1`… (the second dimension is `d2`). `dashboards_query` also takes any ids an agent gives, or none, and renumbers them by position. A document that does
not fit the schema stops the server at start, with every problem named: a key it does not have, at
any depth, is one (a `lock` at the root rather than in `scope` says `Unknown key "lock"`, and
`scope.locks` says `Did you mean "lock"?`), so a misplaced lock never leaves a dashboard unlocked.
A widget's `display` takes the options its kind lists (a kind of your own keeps any), and a
plugin's data goes in `ext`, which keeps keys of its own. A member the model lacks is refused when its tile runs, with the member named. `examples/acme/src/dashboards/` has fuller ones: filters, groups, shares, every chart kind.

## 4. Mount the handler

With node-postgres, hand the library your `Pool`: `nodePostgres(pool)` gives the query
connection and the store, set up the safe way (one snapshot per request on one pooled client,
the request's timeout stopping a slow query in the database, every store write one
transaction). It works the same behind PgBouncer in transaction mode. Another driver, or a
wrapper of your own, plugs into `postgresConnection` and `postgresStore`: each takes a `run`
(rows as arrays for the connection, as objects for the store) and, for one snapshot per request
and a transaction per write, a `transaction`. With PGlite (`npm install @electric-sql/pglite`),
say. Give it a folder (`new PGlite("./pgdata")`), not memory: the CLI runs in a process of its
own, and `init` and `check` read your data only from a database both can open.

```ts
import { PGlite } from "@electric-sql/pglite";
import { postgresConnection, postgresStore } from "derive-dashboards";

const db = new PGlite("./pgdata");

const connection = postgresConnection({
	run: async (text, params) => (await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
	transaction: (fn) =>
		db.transaction((tx) =>
			fn(async (text, params) => (await tx.query<unknown[]>(text, [...params], { rowMode: "array" })).rows),
		),
});
const store = postgresStore({
	run: async (text, params) => (await db.query<Record<string, unknown>>(text, [...params])).rows,
	transaction: (fn) =>
		db.transaction((tx) =>
			fn(async (text, params) => (await tx.query<Record<string, unknown>>(text, [...params])).rows),
		),
});
```

Each `run` gets the request's `{ signal }` as a third argument: stop the statement when it
aborts. `nodePostgres` does this for you, cancelling a running statement with
`pg_cancel_backend` when the viewer leaves or the deadline passes.

With postgres.js (Drizzle's and many apps' client), hand the library the app's own `sql`:
`.values()` gives rows as arrays, `begin` a transaction, and `cancel()` stops a statement.

```ts
import postgres from "postgres";
import { postgresConnection, postgresStore } from "derive-dashboards";

const sql = postgres(process.env.DATABASE_URL!); // or the client the app already has

type Db = Pick<postgres.Sql, "unsafe">;
type Options = { signal?: AbortSignal };
const stopping = (query: { cancel(): void }, options?: Options) =>
	options?.signal?.addEventListener("abort", () => query.cancel(), { once: true });

const arrays = (db: Db) => async (text: string, params: readonly unknown[], options?: Options) => {
	const query = db.unsafe(text, [...params] as postgres.ParameterOrJSON<never>[]).values();
	stopping(query, options);
	return (await query) as unknown[][];
};
const objects = (db: Db) => async (text: string, params: readonly unknown[], options?: Options) => {
	const query = db.unsafe(text, [...params] as postgres.ParameterOrJSON<never>[]);
	stopping(query, options);
	return (await query) as Record<string, unknown>[];
};

const connection = postgresConnection({
	run: arrays(sql),
	transaction: (fn) => sql.begin((tx) => fn(arrays(tx))),
});
const store = postgresStore({
	run: objects(sql),
	transaction: (fn) => sql.begin((tx) => fn(objects(tx))),
});
```

```ts
import { deriveDashboards, nodePostgres } from "derive-dashboards";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const { connection, store } = nodePostgres(pool);

export const dashboards = deriveDashboards({
	model,
	viewer: async (request) => sessionViewer(request), // null when signed out
	access: { can: (viewer, verb, resource) => yourRules(viewer, verb, resource) },
	connections: { main: connection },
	dashboards: [{ key: "overview", document: overview }], // defined in code, version 0
	time: { timezone: "America/New_York" }, // a dashboard's own zone wins; UTC when neither says
	secret: process.env.DASHBOARDS_SECRET, // seals drill links and cursors; required in production
});
```

`dashboards.handler` takes a Fetch `Request` and returns a `Response`, for `GET` and `POST`
under `/api/dashboards`. Mount it in your framework:

```ts
// Hono
app.all("/api/dashboards/*", (c) => dashboards.handler(c.req.raw));

// Next.js: app/api/dashboards/[...path]/route.ts
const handler = (request: Request) => dashboards.handler(request);
export { handler as GET, handler as POST };
```

Express and `node:http` speak Node's request and response, not fetch's. Mount `nodeHandler` from
`derive-dashboards/node`: it builds the `Request` (the body read from the stream, or taken from
`req.body` when `express.json()` got there first), streams the answer back a line at a time as
tiles finish, and stops the queries when the viewer leaves. An error before anything is sent
goes to Express's `next`, with the app's own headers still on the response.

```ts
import express from "express";
import { nodeHandler } from "derive-dashboards/node";

const app = express();
app.use("/api/dashboards", nodeHandler(dashboards));
app.listen(3000);
```

```ts
import { createServer } from "node:http";
import { nodeHandler } from "derive-dashboards/node";

createServer(nodeHandler(dashboards)).listen(3000);
```

The path you mount at is the handler's `basePath`, `/api/dashboards` unless you set it: mounted
at `/internal/boards`, pass `deriveDashboards({ basePath: "/internal/boards", … })`, or every
request is answered `404 NOT_FOUND … outside basePath`. `nodeHandler` takes what
`deriveDashboards` returned, or its `handler`; anything else is refused as the mount is made.
A body parser before the mount is fine when it is `express.json()`, `express.text()` or
`express.raw()`, within its size limit: `express.json()` refuses a body over 100 kB with its
own 413, which a large edit or drill can pass, so mount the handler before the parser or raise
the limit for its path (`express.json({ limit: "1mb" })`). The page's console says when that
happened. A form another parser read (`express.urlencoded()`) is refused with `BODY_INVALID`,
as the form itself is: the handler reads JSON only.

The request's URL comes from the Host header and the socket. Behind a proxy you run that sets
`x-forwarded-proto` and `x-forwarded-host`, pass `nodeHandler(dashboards, { trustProxy: true })`
so the browser's origin matches; leave it off otherwise, since any client can send those headers.

An Express app usually signs its users in with middleware that leaves them on the request
(`req.user`, `req.session`). Your `viewer` is handed a fetch `Request`, which has neither:
`nodeRequest(request)`, from the same entry, is the Node request it was built from, so `viewer`
reads who signed in there and does not check the session a second time.

```ts
import { type NodeRequest, nodeRequest } from "derive-dashboards/node";

viewer: (request) => {
	const node: (NodeRequest & { user?: AppUser }) | undefined = nodeRequest(request);
	const user = node?.user;
	return user === undefined ? null : { id: user.id, tenant: { org: user.orgId } };
},
```

`access.can` grants only when it answers `true` (or a promise of `true`); any other answer
refuses. Without an `access.can` function the server does not start: `deriveDashboards` throws
`AccessOptionError`, naming the option.

`secret` is the key the server seals drill links, drill answers and records cursors with. Set
it to the same long random value on every instance, at least 32 bytes (`openssl rand -base64 32`):
a shorter one stops the server at start, as does an option `deriveDashboards` does not have at
any depth (`secrt` names `secret` as the one meant, and is a type error too) or one of the wrong
value (`cache.quantum` is a whole number of seconds, 1 or more). Every start-up refusal is a
`StartError` with a `code` from [the errors list](errors.md#start-up-refusals) and each problem
at its path in `issues`; `AccessOptionError` and `DashboardDocumentError` are kinds of it. Without it each process makes its own
key: links break across instances, serverless invocations and restarts. The server warns when
it starts in production (`NODE_ENV=production`), and elsewhere the first time it issues a drill.

### Let people edit

Viewing needs no store. Editing does: with a store, those your `can` allows to `edit` a
dashboard see Edit in `<Dashboard>`, change their own draft, and publish it for everyone
([Access](concepts.md#access) says which verb each action asks for). Add the store in the
same database. Its tables go in your own schema: `derive-dashboards generate --orm drizzle` (or `--orm sql`)
writes them for your tool ([the store](store.md)).

In the app, `<DashboardList onOpen={setOpen} />` lists the dashboards and offers
+ New dashboard to those who may make one; `<Dashboard id={open} />` opens one. Editors drag
a tile by its grip and resize it by its corner (or use the arrow keys), and History lists
the published versions with Restore. Pass `authorName` to the provider to show who made each.

```ts
// The store from `nodePostgres(pool)` above. No schema tool? `await createTables(store)`
// makes its tables itself.
export const dashboards = deriveDashboards({ /* model, viewer, access, connections, … */ database: store });
```

The [CLI](cli.md) proposes a model from your tables (`derive-dashboards init`, with
`--tenant org=org_id` for an app of many tenants) and proves one against the database (`derive-dashboards check`). Every endpoint
is listed in [endpoints](endpoints.md).
Metrics already in dbt or Cube? `derive-dashboards init --from dbt|cube <path>` imports them.

Case-insensitive (`"ci"`) members need one function in the database: run
`foldFunctionSql()` from `derive-dashboards/core/engine` once.

## 5. Show a dashboard

```tsx
import "derive-dashboards/react/theme.css";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";
import { RECHARTS_RENDERERS } from "derive-dashboards/recharts";
import type { dashboards } from "./server"; // the type only: no server code in the bundle

const client = createDashboardsClient<typeof dashboards>(); // the handler at /api/dashboards

<DashboardsProvider client={client} renderers={RECHARTS_RENDERERS} viewerKey={user.id}>
	<Dashboard id="default:overview" />
</DashboardsProvider>;
```

`RECHARTS_RENDERERS` draws line and bar charts with Recharts. The package's own charts need
nothing installed and draw twelve more kinds (area, small multiples, heatmap, funnel, parts,
calendar, slope, interval, density, scatter, chord and loom): pass
`CHARTS_RENDERERS` from `derive-dashboards/charts-react` and import its `chart.css`
([React, Charts](react.md#charts)).

A dashboard defined in code is opened by `default:<key>` (here `default:overview`): the key
you gave it in `dashboards`. Once someone customizes it, the stored copy keeps that id, so
links never change. A dashboard people made has its own id, from the list or from
`/dashboards/new`.

`createDashboardsClient<typeof dashboards>()` is typed from your server, the way better-auth's
client is typed from `auth`: `client.call("/dashboards/get", { dashboardId })` takes each
endpoint's body and gives its answer, your plugins' endpoints included, and a wrong path or
body shape does not compile. Member names inside a free query (`/query/run`) are checked by the
server, which names the member a typo most likely meant ("Did you mean ..."); `MemberId<typeof model>` types them in your code. Import the server's type only (`import type`), never its code.

`<Dashboard>` takes `editable={false}` to show a dashboard read-only whatever the viewer may
do, and `onPublish` to hear each publish (to log it or say so).

`viewerKey` is whoever is signed in: answers are cached per provider, and a new key starts an
empty cache, so one person never sees another's numbers after a switch.

People build their own widgets with the widget builder, one full page: search for a measure,
group, filter, add a share or a change, and watch the chart redraw. It runs each preview as a
free query under the viewer's own access, and hands the finished widget to `onSave`:

```tsx
import { WidgetBuilder } from "derive-dashboards/react";

<WidgetBuilder backLabel="Team overview" onSave={(widget) => save(widget)} onCancel={close} />;
```

What it can make:

- **Time:** any grain from hour to year; a preset range, a rolling one ("the previous 3 complete
  months") or fixed days, both ends included, in the dashboard's zone.
- **Filters:** the operators each field's type has: is, is not, contains, starts with, more or
  less than, between, is empty, has a value. Conditions match all or any of each other, and a
  group inside matches all, any or none of its own. Time fields are limited in Over time.
- **Calculations:** share, change and difference, or a formula over the widget's measures by
  name (`Hours logged / Tasks`), checked as you type.

A filter it cannot show (a viewer value, a variable, deeper nesting) is listed as one row and
saved exactly as written.

`useBuilder()` is the same builder without its look, for a host that draws its own, and
`<WidgetPreview widget={widget} />` draws a saved widget from its own query.

`<Explore>` is a page to ask a new question on, outside any dashboard: the question reads as
one sentence over its answer, each part a button that changes it (the builder's own rules
under it), with Add to dashboard, Copy link and Start over; `<Dashboard onExplore>` gives each tile an
Explore that opens it there on the numbers it showed, and Save to tile writes it back. The
host keeps the chart in its address with `encodeExplore` and `decodeExplore`:
[Explore](react.md#explore).

`locale` sets how numbers and dates read. `messages` replaces any of the words the
components show ("Other", "Total", "Loading", the date-range presets and the rest), for
another language or house style; `ENGLISH` holds the defaults and their keys.

`examples/acme` is a complete host with fake data. Build it and serve it:

```bash
pnpm build && pnpm --filter example-acme build:web && pnpm --filter example-acme serve
```

Then open http://localhost:4317 and sign in as Ada (who edits), Grace (who views), the
Research agent (which edits and publishes as itself) or Hal (another company).

Building your own edit UI, keeping the tab and filters in your URL, and wiring an agent are in
[React](react.md) and [endpoints](endpoints.md). In a Vue 3 app, step 5 is the same three
components from `derive-dashboards/vue`, in a template: [Vue](vue.md). The sample has that page
too, at http://localhost:4317/vue/.

To let an agent ask and edit, add two tools to your MCP server: [MCP](mcp.md).

## 6. Drill in

Drill-in needs no setup. A click on a bar, a point, a table row or a number opens what is
behind it in a dialog over the dashboard. You can break the value down by another field, follow it over time, or inspect the contributing records. Rows opens the dialog on Records. Four optional settings make it read like your app:

```ts
// The server: where an item's page is, by source. Plain data, so a Server Component or the
// MCP server can pass the same map.
export const dashboards = deriveDashboards({
	/* model, viewer, access, connections, secret, … */
	itemLinks: { order: "/orders/{id}" },
});
```

```ts
// The model: what one row is called, and which field names it in a list.
order: {
	// ...as above, plus:
	noun: { one: "order", other: "orders" },
	records: { title: "number", columns: ["status", "createdAt"], order: [["createdAt", "desc"]] },
	dimensions: {
		number: { kind: "string", column: "number", collation: "binary" }, // "#1042"
		// ...status and createdAt as above
	},
},
```

- `itemLinks` turns each item into a link (`{id}` is the key's value; [the template
  reference](react.md#item-links) covers compound and hidden keys).
- `noun` makes the panel say "14 orders" rather than "14 rows".
- `records.title` is the field that names an item in a list. Without `records`, records appear
  to 12 safe fields, newest first.
- `secret` (step 4) is required in production and whenever more than one instance serves the
  app: a drill link sealed by one instance must open on another.

Turn drilling off for the whole server with `drill: false` on `deriveDashboards`, for one
dashboard with `<Dashboard drill={false} />`, or for one source or field with `drill: false` in
the model. [React](react.md#drill-in) places the parts yourself; [Concepts](concepts.md#drill-in)
says what a drill shows and who may see it.

## Answer a query today, without a database

The oracle answers any query over plain rows. It is the reference every engine is tested
against, and it is useful for checking a model:

```ts
import { evaluate } from "derive-dashboards/core/oracle";

const result = evaluate({
	model,
	data: { order: rows },
	query: { kind: "aggregate", source: "order", measures: [{ id: "m1", measure: "order.revenue" }] },
	principal: { channel: "user", viewer: { id: "u1" } }, // with tenants: tenant: { org: "o1" }
	now: new Date(),
	calendar: { timezone: "America/New_York", weekStart: 1, fiscalYearStartMonth: 1 },
});
```


## Loading a dashboard

A dashboard opens in one request (`/dashboards/open`): its document, its tiles, the filter bar's
fields and its notes, each on its own line as soon as it is ready. The tiles on screen come first,
the rest after them. A new filter or a refresh asks for the tiles alone, also in one request. When
a person jumps down the page to tiles the server has not reached, that request ends and a new one
starts with those. One request reads at most 50 tiles; a larger tab asks for the rest next. A
widget that draws without a query is not in it.

Each tile is allowed or refused by itself. One person may see five tiles of eight: they get those
five and a refusal for each of the other three, the same as if they asked for each alone. What a
request needs more than once, it asks once: the signed-in viewer, your context, the document, each
answer of `access.can`, and each chart's data when two tiles show the same chart.

### When your access rules are in your database

`access.can` runs once for each different question in a request, and a dashboard has many: each
source and field it reads, when you set `everyRead`. Load your rules once with `perRequest`, and
answer every question from them:

```ts
import { deriveDashboards, perRequest } from "derive-dashboards";

const grantsOf = perRequest((_request, viewerId: string) => db.loadGrants(viewerId));

export const dashboards = deriveDashboards({
	access: {
		can: async (viewer, verb, resource, at) =>
			(await grantsOf(at?.request, viewer.id)).allows(verb, resource),
	},
	// model, viewer, connections, …
});
```

`perRequest` works in `viewer`, `context.resolve`, `hosted` and `connections` too. Put everything
the answer depends on in its arguments, the viewer's id first. Before a change is saved your rules
are loaded again and checked against what it reads, so nobody saves a chart of data they have just
lost. Each `dashboards.api` call on your server is a request of its own.

### Keep it that way

Add one test. It makes dashboards of 1, 10 and 30 tiles on your own server, opens, refreshes and
filters them, and fails when more tiles ask your database more questions, when a chart's data is
read twice, or when a tile gets no answer. It keeps the counts in a snapshot, so a change that adds
a question shows it.

```ts
import { openingSuite, statementLog } from "derive-dashboards/testing"; // needs vitest

openingSuite("our dashboards", async () => {
	const log = statementLog();
	const app = await startApp({
		connection: postgresConnection({ run: log.charts(runArrays) }),
		// Every other query your server sends: the store's and your own rules'.
		run: log.asks(runObjects),
	});
	return {
		url: "https://app.test/api/dashboards",
		handler: app.fetch, // your own route, so what it does around the library counts
		headers: { cookie: await signIn("ada") },
		queries: [
			{
				kind: "aggregate",
				source: "order",
				measures: [{ id: "n", measure: "order.count" }],
				dimensions: [{ id: "s", member: "order.status" }],
			},
		],
		log,
	};
});
```

If your app uses `nodePostgres(pool)`, give the test's app `postgresConnection` and `postgresStore`
over the same pool, as above, so each `run` can be heard.

Give one query for each source, by a dimension that has rows. The first must be by a text
dimension: the suite filters by one of its values. The person must be able to make a dashboard; if
nobody can, give `save`. If your page opens dashboards in its own way, give `open`.
`examples/widgets/opening.test.ts` and `examples/acme/test/opening.test.ts` are complete ones.

### Start before your page's code has loaded

Ask in the page's head and give the response to the provider. The dashboard uses what it holds and
asks for anything that does not fit (another person's context, a different tab or filter).

```html
<script>
	window.dashboard = fetch("/api/dashboards/dashboards/open", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			dashboardId: "default:overview",
			tab: { first: 6, after: 44 },
			beside: ["/meta"],
		}),
	});
</script>
```

```tsx
<DashboardsProvider client={client} opening={window.dashboard}>
```

Send the page's filters as `picks` and its tab as `tab.id`. With a `context`, send the header
`x-dashboards-context: encodeContext(context)` (from `derive-dashboards/core`).

### Settings

To change animation speed, set `motion="fast"`, `"normal"`, or `"off"` on
`DashboardsProvider`. Both React and Vue accept custom drill timings.
See [motion settings and examples](react.md#set-drill-motion).

| To limit | Set |
| --- | --- |
| Widget jobs in one request | `query.concurrency` (default 6) |
| Reads on a custom source | `customSource({ answer, concurrency: 4 })` |
| Transactions on a PostgreSQL connection | `nodePostgres(pool, { concurrency: 4 })` or `postgresConnection({ run, transaction, concurrency: 4 })` |

When your app already holds a transaction for the request, such as one that sets who is reading for
row security, give `postgresConnection({ run, inTransaction: true })` per request: the library then
begins none of its own, and one failed tile does not spoil the others.

A widget can issue several reads. Reuse the connection object so all requests
share its limit. Without a transaction, `postgresConnection` limits statements.

If a static custom connection gives repeatable reads within a request, list
its connection name in `query.shareReads`. The kit then shares identical
grouped reads within the tile stream. Each tile keeps its own deadline. Use this
only if the adapter permits reusing results and skipping repeat calls. Each
widget keeps its own drill origin. Connections selected by request and SQL
sessions keep their own reads.
