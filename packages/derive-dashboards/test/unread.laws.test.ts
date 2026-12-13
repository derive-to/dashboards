import { defineModel } from "@derive-to/dashboards-core";
import { beforeAll, expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { memoryStorage } from "../src/storage";
import { call, db, fixtureOptions } from "./fixture";

const { options, statements } = fixtureOptions();
const { task } = options.model.sources;
const model = defineModel({
	...options.model,
	sources: {
		task: {
			...task,
			measures: {
				...task.measures,
				cost: { kind: "sum", of: "cost", numeric: { scale: 2, stored: "decimal" }, merge: "sum" },
			},
		},
	},
});
const admin = { id: "u1", tenant: { org: "a" }, roles: ["admin"] };
const cost = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.cost" }],
} as const;
const count = { ...cost, measures: [{ id: "m1", measure: "task.count" }] };
const grouped = { ...cost, dimensions: [{ id: "d1", member: "task.status" }] };

beforeAll(async () => {
	await db.exec(`ALTER TABLE task ADD COLUMN cost numeric;
UPDATE task SET cost=CASE WHEN id='t3' THEN 5000.001 ELSE 1.25 END`);
});

it("a strict reader refuses the same partial result even from a shared cache, without withholding other readers' complete totals", async () => {
	const host = {
		...options,
		model,
		drill: false,
		cache: { ttl: 120 },
		secondaryStorage: memoryStorage(),
	};
	const regular = deriveDashboards(host).api;
	const request = { viewer: admin, body: { query: cost } };
	const partial = await regular.queryRun(request);
	expect(partial).toMatchObject({
		status: "partial",
		receipt: { warnings: [{ code: "VALUE_UNREAD" }] },
	});
	const before = statements();
	const strict = deriveDashboards({ ...host, query: { rejectUnread: true } }).api;
	await expect(strict.queryRun(request)).rejects.toMatchObject({
		status: 422,
		code: "VALUE_UNREAD",
	});
	expect(statements()).toBe(before);
	const owner = await strict.queryRun({ ...request, viewer: { ...admin, roles: [] } });
	expect(owner).toMatchObject({ status: "complete", rows: [[{ v: "1.25" }]] });
	expect(await regular.queryRun(request)).toMatchObject({ status: "partial" });
});

it("a cut can hide an unread value in the status, but never in a strict batch", async () => {
	const base = { ...options, model, query: { maxRows: 1 } };
	const ask = (handler: (r: Request) => Promise<Response>) =>
		call(
			"/query/batch",
			"admin",
			{ queries: [grouped, { ...count, dimensions: grouped.dimensions }, count] },
			{ handler },
		);
	const regular = await ask(deriveDashboards(base).handler);
	expect(regular.body.results[0]).toMatchObject({
		status: "truncated",
		receipt: { warnings: [{ code: "ROW_CAP" }, { code: "VALUE_UNREAD" }] },
	});
	const strict = await ask(
		deriveDashboards({ ...base, query: { maxRows: 1, rejectUnread: true } }).handler,
	);
	expect(strict.body.results).toMatchObject([
		{ error: { code: "VALUE_UNREAD" } },
		{ status: "truncated" },
		{ rows: [[{ v: "3" }]] },
	]);
});
