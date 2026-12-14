import {
	defineModel,
	type Resource,
	type Viewer,
	type WireFilter,
} from "@derive-to/dashboards-core";
import { expect, it } from "vitest";
import { deriveDashboards } from "../src/index";
import { call, db, fixtureOptions } from "./fixture";

const can = (viewer: Viewer, _verb: string, resource: Resource) =>
	viewer.id !== "u3" || resource.kind !== "source" || resource.id !== "project";

it("lists and reads a named path only when the viewer can read every source", async () => {
	const { options, statements } = fixtureOptions();
	const task = options.model.sources.task;
	const link = (to: string) => ({ to, on: [["id", "id"]], relationship: "one_to_one" }) as const;
	const model = defineModel({
		...options.model,
		sources: {
			task: {
				...task,
				joins: { project: link("project") },
				paths: { region: { to: "area", via: ["project", "area"] } },
			},
			project: { ...task, joins: { area: link("area") } },
			area: task,
		},
	});
	const query = {
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.count" }],
		dimensions: [{ id: "d1", member: "task.region.status" }],
	};
	const { handler } = deriveDashboards({
		...options,
		model,
		access: { can },
	});
	expect((await call("/query/run", "narrow", { query }, { handler })).status).toBe(403);
	expect(statements()).toBe(0);
	expect((await call("/query/run", "admin", { query }, { handler })).status).toBe(200);
	const meta = async (viewer: string) => (await call("/meta", viewer, undefined, { handler })).body;
	expect(await meta("admin")).toMatchObject({
		sources: [
			{ name: "task", joins: [{ name: "project" }, { name: "region", source: "area" }] },
			{ name: "project" },
			{ name: "area" },
		],
	});
	expect(await meta("narrow")).toMatchObject({
		sources: [{ name: "task", joins: [] }, { name: "area" }],
	});
});

it("invalidates answers when data used only inside a definition changes", async () => {
	const { options } = fixtureOptions();
	await db.exec("CREATE TABLE area AS TABLE task");
	const { task } = options.model.sources;
	const link = (to: string) => ({ to, on: [["id", "id"]], relationship: "many_to_one" }) as const;
	const where = { member: "task.district.status", op: "equals", values: ["done"] } as const;
	const sameStatus = { kind: "ref", join: "project", label: "status" } as const;
	const model = defineModel({
		...options.model,
		sources: {
			task: {
				...task,
				joins: { project: link("project") },
				paths: { district: { to: "area", via: ["project", "area"] } },
				measures: { ...task.measures, finished: { kind: "count", merge: "sum", where } },
				dimensions: { ...task.dimensions, current: sameStatus },
			},
			project: { ...task, joins: { area: link("area") } },
			area: { ...task, table: "area" },
		},
	});
	const dash = deriveDashboards({ ...options, model, cache: { ttl: 60 } });
	const run = async (measure: string, filters?: WireFilter) => {
		const query = { kind: "aggregate", source: "task", measures: [{ id: "m1", measure }], filters };
		const response = await call("/query/run", "admin", { query }, { handler: dash.handler });
		expect(response.body.error).toBeUndefined();
		expect(response.status).toBe(200);
		return response.body;
	};
	const filtered = () => run("task.count", where);
	const defined = () => run("task.finished");
	const byLabel = () =>
		run("task.count", { member: "task.current", op: "equals", values: ["done"] });
	const invalidate = (source: string) =>
		dash.api.cache.invalidate({ tenant: { org: "a" }, sources: [source] });
	for (const result of await Promise.all([filtered(), defined(), byLabel()]))
		expect(result.rows).toMatchObject([[{ v: "2" }]]);
	expect((await defined()).receipt).toMatchObject({ cache: "hit" });
	await db.exec("UPDATE area SET status='open' WHERE id='t1'");
	await invalidate("area");
	expect((await filtered()).rows).toMatchObject([[{ v: "1" }]]);
	expect((await defined()).rows).toMatchObject([[{ v: "1" }]]);
	expect((await byLabel()).receipt).toMatchObject({ cache: "hit" });
	await invalidate("project");
	for (const result of await Promise.all([filtered(), defined(), byLabel()]))
		expect(result.receipt).toMatchObject({ cache: "miss" });
});

const done = { member: "task.project.status", op: "equals", values: ["done"] } as const;

it.each([
	["source", { where: done }, "task.count", []],
	["ratio", {}, "task.rate", []],
	["required", {}, "task.count", [{ on: "task", filter: done }]],
] as const)(
	"tracks a %s condition through the answer cache",
	async (_case, rule, measure, required) => {
		const { options } = fixtureOptions();
		const task = options.model.sources.task;
		const model = defineModel({
			...options.model,
			sources: {
				task: {
					...task,
					...rule,
					joins: { project: { to: "project", relationship: "one_to_one", on: [["id", "id"]] } },
					measures: {
						...task.measures,
						done: { kind: "count", merge: "sum", where: done },
						rate: { kind: "ratio", numerator: "done", denominator: "count", merge: "none" },
					},
				},
				project: task,
			},
		});
		const dash = deriveDashboards({
			...options,
			model,
			cache: { ttl: 60 },
			compose: { required: () => required },
		});
		const query = { kind: "aggregate", source: "task", measures: [{ id: "m1", measure }] };
		const run = async () => {
			const response = await call("/query/run", "admin", { query }, { handler: dash.handler });
			expect(response.body.error).toBeUndefined();
			return response.body.receipt;
		};
		expect(await run()).toMatchObject({ cache: "miss" });
		expect(await run()).toMatchObject({ cache: "hit" });
		await dash.api.cache.invalidate({ tenant: { org: "a" }, sources: ["project"] });
		expect(await run()).toMatchObject({ cache: "miss" });
	},
);
