# Quick start

> **Status.** Not on npm yet: install from this repository. Every step below works today on
> Postgres, and the Acme sample (`examples/acme`) runs all of them, with editing, review,
> history, links and agents. Archiving and SQLite come next.

## 1. Describe your data

A model lists your tables as sources, with their measures and dimensions. Every source must
say how it is tied to a tenant and which rows a person may read. There is no default for
either.

```ts
import { defineModel } from "@derive-dashboards/core";

export const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {
		owners: { rules: [{ when: { roles: ["owner"] }, allow: "all" }] },
	},
	sources: {
		order: {
			table: "orders",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: "owners",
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
with its path, for example `sources.order.policy: Every source needs a row policy.`

## 2. Get typed ids

Member ids come from the model, so a typo does not compile:

```ts
import type { MemberId } from "@derive-dashboards/core";

type Member = MemberId<typeof model>;
const ok: Member = "order.revenue";
// @ts-expect-error "revenu" is not a member
const typo: Member = "order.revenu";
```

## 3. A dashboard in code

A dashboard is a document: its widgets, each with a stored query over the model, and where
each sits on a 12-column grid. One with a single number:

```ts
import type { CodeDashboard } from "@derive-dashboards/core";

export const overview: CodeDashboard["document"] = {
	specVersion: 1,
	meta: { title: "Overview" },
	tabs: [{ id: "main", title: "Overview", layout: [{ widget: "revenue", x: 0, y: 0, w: 4, h: 2 }] }],
	widgets: {
		revenue: {
			kind: "number",
			title: "Revenue",
			queries: {
				main: { kind: "aggregate", source: "order", measures: [{ id: "r", measure: "order.revenue" }] },
			},
		},
	},
	controls: [],
	scope: { bySource: {} },
};
```

A document that does not fit the schema stops the server at start, with every problem
named; a member the model lacks is refused when its tile runs, with the member named. `examples/acme/src/dashboards.ts` has a fuller one: filters, groups, shares.

## 4. Mount the handler

`postgresConnection` works with any Postgres driver: give it a function that runs one statement
and returns rows as arrays, and, for one snapshot per request, one that runs a transaction.
That function is handed `begin`, which starts the transaction with its snapshot and timeout
in one round trip; send it in place of your own BEGIN and set `sendsBegin: true` (the
docstring of `postgresConnection` has the node-postgres version).

```ts
import { deriveDashboards, postgresConnection } from "derive-dashboards";

export const dashboards = deriveDashboards({
	model,
	viewer: async (request) => sessionViewer(request), // null when signed out
	access: { can: (viewer, verb, resource) => yourRules(viewer, verb, resource) },
	connections: {
		main: postgresConnection({
			run: async (text, params) => (await pool.query({ text, values: [...params], rowMode: "array" })).rows,
		}),
	},
	dashboards: [{ key: "overview", document: overview }], // defined in code, version 0
	time: { timezone: "America/New_York" }, // a dashboard's own zone wins; UTC when neither says
});

app.all("/api/dashboards/*", (c) => dashboards.handler(c.req.raw));
```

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
import { createTables, postgresStore } from "derive-dashboards";

// The store's `run` returns rows as objects; the source's (above) returns them as arrays.
const database = postgresStore({
	run: async (text, params) => (await pool.query(text, [...params])).rows,
	// One client for the whole transaction, so the store's writes commit or roll back together.
	transaction: async (fn) => {
		const client = await pool.connect();
		try {
			await client.query("BEGIN");
			const out = await fn(async (text, params) => (await client.query(text, [...params])).rows);
			await client.query("COMMIT");
			return out;
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		} finally {
			client.release();
		}
	},
});
// No schema tool? `await createTables(database)` makes them itself.

// Then give it to the server, beside the options above:
export const dashboards = deriveDashboards({ /* model, viewer, access, connections, … */ database });
```

The [CLI](cli.md) proposes a model from your tables (`derive-dashboards init --tenant
org=org_id`) and proves one against the database (`derive-dashboards check`). Every endpoint
is listed in [endpoints](endpoints.md).

Case-insensitive (`"ci"`) members need one function in the database: run
`foldFunctionSql()` from `@derive-dashboards/core/engine` once.

## 5. Show a dashboard

```tsx
import "@derive-dashboards/react/theme.css";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "@derive-dashboards/react";
import { RECHARTS_RENDERERS } from "@derive-dashboards/recharts";
import type { dashboards } from "./server"; // the type only: no server code in the bundle

const client = createDashboardsClient<typeof dashboards>(); // the handler at /api/dashboards

<DashboardsProvider client={client} renderers={RECHARTS_RENDERERS} viewerKey={user.id}>
	<Dashboard id="default:overview" />
</DashboardsProvider>;
```

A dashboard defined in code is opened by `default:<key>` (here `default:overview`): the key
you gave it in `dashboards`. Once someone customizes it, the stored copy keeps that id, so
links never change. A dashboard people made has its own id, from the list or from
`/dashboards/new`.

`createDashboardsClient<typeof dashboards>()` is typed from your server, the way better-auth's
client is typed from `auth`: `client.call("/dashboards/get", { dashboardId })` takes each
endpoint's body and gives its answer, your plugins' endpoints included, and a wrong path or
body does not compile. Import the server's type only (`import type`), never its code.

`<Dashboard>` takes `editable={false}` to show a dashboard read-only whatever the viewer may
do, and `onPublish` to hear each publish (to log it or say so).

`viewerKey` is whoever is signed in: answers are cached per provider, and a new key starts an
empty cache, so one person never sees another's numbers after a switch.

People build their own widgets with the widget builder, one full page: search for a measure,
group, filter, add a share or a change, and watch the chart redraw. It runs each preview as a
free query under the viewer's own access, and hands the finished widget to `onSave`:

```tsx
import { WidgetBuilder } from "@derive-dashboards/react";

<WidgetBuilder backLabel="Team overview" onSave={(widget) => save(widget)} onCancel={close} />;
```

`useBuilder()` is the same builder without its look, for a host that draws its own, and
`<WidgetPreview widget={widget} />` draws a saved widget from its own query.

`locale` sets how numbers and dates read. `messages` replaces any of the words the
components show ("Other", "Total", "Loading", the date-range presets and the rest), for
another language or house style; `ENGLISH` holds the defaults and their keys.

`examples/acme` is a complete host with fake data. Build it and serve it:

```bash
pnpm -r build && pnpm --filter example-acme build:web && pnpm --filter example-acme serve
```

Then open http://localhost:4317 and sign in as Ada (who edits), Grace (who views), the
Research agent (which edits and publishes as itself) or Hal (another company).

Building your own edit UI, keeping the tab and filters in your URL, and wiring an agent are in
[React](react.md) and [endpoints](endpoints.md).

## Answer a query today, without a database

The oracle answers any query over plain rows. It is the reference every engine is tested
against, and it is useful for checking a model:

```ts
import { evaluate } from "@derive-dashboards/core/oracle";

const result = evaluate({
	model,
	data: { order: rows },
	query: { kind: "aggregate", source: "order", measures: [{ id: "m1", measure: "order.revenue" }] },
	principal: { channel: "user", viewer: { id: "u1", tenant: { org: "o1" }, roles: ["owner"] } },
	now: new Date(),
	calendar: { timezone: "America/New_York", weekStart: 1, fiscalYearStartMonth: 1 },
});
```
