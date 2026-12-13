import { expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import {
	type DimensionId,
	defineModel,
	queryClosure,
	validateModel,
	type WireQuery,
} from "../src/index";
import { customAnswer, oracleAnswer } from "./custom-engine";

const common = {
	in: "main",
	key: ["id"],
	tenant: { columns: { org: "org" } },
	measures: { count: { kind: "count", merge: "sum" } },
	dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
} as const;
const area = { to: "area", via: ["site", "area"] } as const;
const visit = {
	...common,
	acknowledgeOpenPolicy: true,
	joins: { site: { to: "site", relationship: "many_to_one", on: [["site", "id"]] } },
	paths: { district: area },
} as const;
const model = {
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		visit,
		site: {
			...common,
			policy: { rules: [{ allow: { column: "owner", op: "equals", viewer: "id" } }] },
			joins: {
				area: { to: "area", relationship: "many_to_one", on: [["area", "id"]] },
				items: { to: "visit", relationship: "one_to_many", on: [["id", "site"]] },
				again: { to: "visit", relationship: "one_to_one", on: [["id", "site"]] },
			},
		},
		area: common,
	},
} as const;

it.each([
	{ district: { ...area, via: [] } },
	{ district: { ...area, via: ["site", "items"] } },
	{ district: { ...area, via: ["site", "missing"] } },
	{ district: { ...area, via: ["district", "area"] } },
	{ district: { to: "visit", via: ["site", "again"] } },
	{ district: { ...area, to: "site" } },
	{ site: area },
	{ name: area },
])("rejects ambiguous, recursive, or non-unique paths %j", (paths) => {
	const sources = { ...model.sources, visit: { ...visit, paths } };
	expect(validateModel({ ...model, sources })).toContainEqual(
		expect.objectContaining({ path: ["sources", "visit", "paths", Object.keys(paths)[0]] }),
	);
});

const data = {
	visit: [1, 2, 3, 4, 5].map((i) => ({ id: String(i), org: "A", site: String(i), name: "visit" })),
	site: [
		{ id: "1", org: "A", owner: "u", area: "1", name: "North" },
		{ id: "2", org: "A", owner: "other", area: "1", name: "Denied" },
		{ id: "3", org: "B", owner: "u", area: "1", name: "Tenant" },
		{ id: "4", org: "A", owner: "u", area: "2", name: "Hidden" },
	],
	area: [
		{ id: "1", org: "A", name: "Coast" },
		{ id: "2", org: "B", name: "Other" },
	],
};

it("applies every hop's scope and checks only the sources read, including locks", async ({
	onTestFinished,
}) => {
	const declared = defineModel(model);
	const db = await fixtureDatabase(declared, data);
	onTestFinished(() => db.close());
	const principal = { channel: "user", viewer: { id: "u", tenant: { org: "A" } } } as const;
	const at = {
		model: declared,
		data,
		principal,
		now: new Date(0),
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	} as const;
	const member: DimensionId<typeof declared> = "visit.district.name";
	const root = {
		source: "visit",
		kind: "aggregate",
		measures: [{ id: "m1", measure: "visit.count" }],
	} as const;
	const grouped = { ...root, dimensions: [{ id: "d1", member }] } as const;
	expect(queryClosure(model, grouped)).toMatchObject({
		sources: ["area", "site", "visit"],
		members: ["area.name", "visit.count"],
		issues: [],
	});
	const run = async (query: WireQuery, locked = false) => {
		const locks = locked
			? ([
					{
						on: "site",
						through: "site",
						filter: { member: "site.name", op: "equals", values: ["North"] },
					},
				] as const)
			: [];
		const input = { ...at, query, locks };
		const sources: unknown[] = [];
		const result = await runQuery(input, {
			run: (sql) => {
				sources.push(sql.sources);
				return session(db).run(sql);
			},
		});
		expect(result.answer).toEqual(oracleAnswer(input));
		return { rows: result.answer.rows, sources };
	};
	expect(await run(root)).toMatchObject({ rows: [[{ v: "5" }]], sources: [["visit"]] });
	expect(await run(root, true)).toMatchObject({
		rows: [[{ v: "1" }]],
		sources: [["site", "visit"]],
	});
	expect(await run(grouped)).toMatchObject({
		rows: [
			["Coast", { v: "1" }],
			[null, { v: "4" }],
		],
		sources: [["area", "site", "visit"]],
	});
	expect(
		await run({ ...root, filters: { member, op: "equals", values: ["Coast"] } }),
	).toMatchObject({ rows: [[{ v: "1" }]], sources: [["area", "site", "visit"]] });
	const forbidden = {
		...at,
		query: root,
		locks: [
			{
				on: "area",
				through: "district",
				filter: { member: "area.name", op: "equals", values: ["Coast"] },
			},
		],
	} as const;
	await expect(runQuery(forbidden, session(db))).rejects.toMatchObject({ code: "JOIN_UNKNOWN" });
	expect(oracleAnswer(forbidden)).toEqual({ error: "JOIN_UNKNOWN" });
	expect(await customAnswer({ ...at, query: grouped })).toMatchObject({ error: "JOIN_UNKNOWN" });
});

it("runs a parent's expression only for a matching visible parent", async ({ onTestFinished }) => {
	const label = {
		kind: "expr",
		expr: { fn: "coalesce", args: [{ col: "name" }, { lit: "Unnamed" }] },
		type: "string",
	} as const;
	const named = { ...common.dimensions, label };
	const declared = defineModel({
		...model,
		sources: {
			...model.sources,
			site: { ...model.sources.site, dimensions: named },
			area: { ...common, dimensions: named },
		},
	});
	const rows = {
		...data,
		area: [{ id: "1", org: "A", name: null }],
		site: data.site.map((row) => (row.id === "1" ? { ...row, name: null } : row)),
	};
	const db = await fixtureDatabase(declared, rows);
	onTestFinished(() => db.close());
	const principal = { channel: "user", viewer: { id: "u", tenant: { org: "A" } } } as const;
	const query = {
		source: "visit",
		kind: "aggregate",
		measures: [{ id: "m1", measure: "visit.count" }],
		dimensions: [
			{ id: "d1", member: "visit.district.label" },
			{ id: "d2", member: "visit.site.label" },
		],
	} as const;
	const input = {
		model: declared,
		data: rows,
		principal,
		query,
		now: new Date(0),
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	} as const;
	const result = await runQuery(input, session(db));
	expect(result.answer).toEqual(oracleAnswer(input));
	expect(result.answer.rows).toEqual(
		expect.arrayContaining([
			["Unnamed", "Unnamed", expect.objectContaining({ v: "1" })],
			[null, "Hidden", expect.objectContaining({ v: "1" })],
			[null, null, expect.objectContaining({ v: "3" })],
		]),
	);
});

it("follows a label on a joined parent with the label owner's scope", async ({
	onTestFinished,
}) => {
	const declared = defineModel({
		...model,
		sources: {
			...model.sources,
			area: {
				...common,
				joins: { place: { to: "place", relationship: "many_to_one", on: [["place", "id"]] } },
				dimensions: {
					...common.dimensions,
					location: { kind: "ref", join: "place", label: "name" },
				},
			},
			place: common,
		},
	});
	const rows = {
		...data,
		area: data.area.map((r) => ({ ...r, place: "10" })),
		place: [{ id: "10", org: "A", name: "Sea" }],
	};
	const db = await fixtureDatabase(declared, rows);
	onTestFinished(() => db.close());
	const principal = { channel: "user", viewer: { id: "u", tenant: { org: "A" } } } as const;
	const query = {
		source: "visit",
		kind: "aggregate",
		measures: [{ id: "m1", measure: "visit.count" }],
		dimensions: [
			{ id: "d1", member: "visit.district.location" },
			{ id: "d2", member: "visit.site.name" },
		],
	} as const;
	const input = {
		model: declared,
		data: rows,
		principal,
		query,
		now: new Date(0),
		calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	} as const;
	const result = await runQuery(input, session(db));
	expect(result.answer).toEqual(oracleAnswer(input));
	expect(result.answer.rows).toContainEqual(["Sea", "North", { t: "int", v: "1" }]);
});
