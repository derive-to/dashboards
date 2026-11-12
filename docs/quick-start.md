# Quick start

> **Status.** Steps 1 and 2 work today. Steps 3 and 4 show the API the first host will use;
> the runtime behind them is the next milestone.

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

## 3. Mount the handler (next milestone)

```ts
import { deriveDashboards } from "derive-dashboards";

export const dashboards = deriveDashboards({
	model,
	database: db,
	sources: { main: pool },
	viewer: async (request) => sessionViewer(request),
	access: { can: (viewer, verb, resource) => yourRules(viewer, verb, resource) },
});

app.all("/api/dashboards/*", (c) => dashboards.handler(c.req.raw));
```

## 4. Show a dashboard (next milestone)

```tsx
import { Dashboard } from "@derive-dashboards/ui";

<Dashboard id="overview" />;
```

## Answer a query today, without a database

The oracle answers any query over plain rows. It is the reference every engine is tested
against, and it is useful for checking a model:

```ts
import { UTC_OFFSET } from "@derive-dashboards/core";
import { evaluate } from "@derive-dashboards/core/oracle";

const result = evaluate({
	model,
	data: { order: rows },
	query: { kind: "aggregate", source: "order", measures: [{ as: "m1", measure: "order.revenue" }] },
	principal: { channel: "user", viewer: { id: "u1", tenant: { org: "o1" }, roles: ["owner"] } },
	now: Date.now() * 1000,
	clock: { calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 }, offsetAt: UTC_OFFSET },
});
```
