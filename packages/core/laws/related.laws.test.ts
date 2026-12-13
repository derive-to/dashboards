import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { afterAll, beforeAll, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { postgres, sqlRelated } from "../src/engine/index";
import { sql } from "../src/engine/sql";
import { defineModel } from "../src/index";

const db = new PGlite({ extensions: { citext } });
const tenant = { columns: { org: "org" } };
const fact = { in: "work", key: ["id"], tenant, policy: "all" } as const;
const money = {
	kind: "sum",
	merge: "sum",
	of: "amount",
	numeric: { stored: "decimal", scale: 2 },
} as const;
const many = (to: string) => ({
	relationship: "one_to_many" as const,
	to,
	on: [
		["org", "org"],
		["code", "job"],
	] as const,
});
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		project: {
			...fact,
			key: ["org", "code"],
			table: "project",
			joins: { jobs: many("item"), paid: many("receipt") },
			acknowledgeOpenPolicy: true,
			dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
			measures: { count: { kind: "count", merge: "sum" } },
		},
		item: {
			...fact,
			table: "item",
			policy: { rules: [{ allow: { column: "owner", op: "equals", viewer: "id" } }] },
			dimensions: { void: { kind: "boolean", column: "void" } },
			measures: {
				gross: money,
				net: { ...money, where: { member: "item.void", op: "equals", values: [false] } },
			},
		},
		receipt: {
			...fact,
			table: "receipt",
			dimensions: {},
			measures: {
				collected: { ...money, numeric: { stored: "minor_units", scale: 2 } },
				least: {
					...money,
					kind: "min",
					merge: "min",
					numeric: { stored: "minor_units", scale: 2 },
				},
				approximate: { ...money, numeric: "float" },
			},
		},
	},
});
const input = {
	model,
	source: "project",
	principal: { channel: "user", viewer: { id: "Ela", tenant: { org: "1" } } },
	now: new Date(0),
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	columns: ["name"],
	measures: [
		{ join: "jobs", measure: "item.gross" },
		{ join: "paid", measure: "receipt.collected" },
		{ join: "jobs", measure: "item.net" },
		{ join: "paid", measure: "receipt.least" },
	],
} as const;
const read = session(db);
beforeAll(async () => {
	await db.exec(`CREATE EXTENSION citext; CREATE TABLE project(org text, code text, name text);
 CREATE TABLE item(id int, org text, job text, owner text, amount numeric, void boolean);
 CREATE TABLE receipt(id int, org text, job text, amount bigint);
 INSERT INTO project VALUES ('1','a','Stone'), ('1','b','Lime'), ('1','c','Clay'), ('2','a','Glass');
 INSERT INTO item VALUES (1,'1','a','Ela',19.20,false),(2,'1','a','Ela',80.80,true),(3,'1','a','Ela',-0.01,false),(4,'1','a','Mia',9.111,false),(5,'2','a','Ela',10.222,false),(6,'1','c','Ela',10.001,true),(7,'1','missing','Ela',1003,false);
 INSERT INTO receipt VALUES (1,'1','a',1151),(2,'1','a',1903),(3,'1','b',0),(4,'2','a',1000)`);
});
afterAll(() => db.close());
it("aligns independent scoped histories once per parent and never silently discards an unread amount", async () => {
	const rows = await sqlRelated(input, read);
	const result = await read.run(
		postgres.compile(sql`SELECT k1,k2,d1,m1,m2,m3,m4,unread FROM (${rows}) a ORDER BY k2`),
	);
	expect(result.rows).toEqual([
		["1", "a", "Stone", "99.99", "30.54", "19.19", "11.51", false],
		["1", "b", "Lime", null, "0.00", null, "0.00", false],
		["1", "c", "Clay", null, null, null, null, true],
	]);
});
it("the parent population can be filtered and read as one relation", async () => {
	const rows = await sqlRelated(
		{ ...input, filters: { member: "project.name", op: "equals", values: ["Stone"] } },
		read,
	);
	const result = await read.run(
		postgres.compile(sql`SELECT sum(m3),bool_or(unread) FROM (${rows}) a`),
	);
	expect(result.rows).toEqual([["19.19", false]]);
});
it.each([
	["jobs", "receipt.collected", "is not a measure"],
	["paid", "receipt.approximate", "Choose an exact sum"],
	["none", "item.gross", "Choose a one-to-many relationship"],
] as const)("refuses %s, %s", async (join, measure, why) => {
	await expect(sqlRelated({ ...input, measures: [{ join, measure }] }, read)).rejects.toThrow(why);
});

it("the join determines membership even when the foreign key is more precise", async () => {
	const mixed = defineModel({
		version: 1,
		sources: {
			site: {
				in: "main",
				key: ["id"],
				policy: "all",
				dimensions: {},
				measures: { count: { kind: "count", merge: "sum" } },
				sql: "SELECT 42 AS id, 9007199254740992::float8 AS code",
				joins: { items: { to: "charge", relationship: "one_to_many", on: [["code", "site"]] } },
			},
			charge: {
				in: "main",
				key: ["id"],
				policy: "all",
				dimensions: {},
				measures: { amount: money },
				sql: "SELECT * FROM (VALUES (1,9007199254740992::bigint,10),(2,9007199254740993::bigint,20)) c(id,site,amount)",
			},
		},
	});
	const rows = await sqlRelated(
		{
			...input,
			model: mixed,
			source: "site",
			columns: [],
			measures: [{ join: "items", measure: "charge.amount" }],
		},
		read,
	);
	const result = await read.run(postgres.compile(sql`SELECT k1,m1,unread FROM (${rows}) a`));
	expect(result.rows).toEqual([[42, "30.00", false]]);
});

it("a parent keeps the actual database comparison for each event including null and case", async () => {
	const compact = { in: "main", key: ["id"], policy: "all" } as const;
	const subset = {
		join: "flags",
		where: { member: "flag.enabled", op: "equals", values: [true] },
	} as const;
	const observed = defineModel({
		version: 1,
		sources: {
			hub: {
				...compact,
				sql: "SELECT 1 AS id",
				dimensions: {},
				measures: { count: { kind: "count", merge: "sum" } },
				joins: { items: { to: "child", relationship: "one_to_many", on: [["id", "parent"]] } },
			},
			child: {
				...compact,
				dimensions: {},
				measures: {
					accepted: { ...money, where: { some: subset } },
					remainder: { ...money, where: { none: subset } },
				},
				sql: "SELECT * FROM (VALUES (1,1,'A'::citext,10.00),(2,1,'a'::citext,20.00),(3,1,NULL::citext,40.00)) val(id,parent,code,amount)",
				joins: { flags: { to: "flag", relationship: "one_to_many", on: [["code", "fk"]] } },
			},
			flag: {
				...compact,
				sql: "SELECT 1 id,'A'::text fk,true enabled",
				dimensions: { enabled: { kind: "boolean", column: "enabled" } },
				measures: { count: { kind: "count", merge: "sum" } },
			},
		},
	});
	const rows = await sqlRelated(
		{
			...input,
			model: observed,
			source: "hub",
			columns: [],
			measures: ["child.accepted", "child.remainder"].map((measure) => ({
				join: "items",
				measure,
			})),
		},
		read,
	);
	const result = await read.run(postgres.compile(sql`SELECT k1,m1,m2,unread FROM (${rows}) a`));
	expect(result.rows).toEqual([[1, "10.00", "60.00", false]]);
});

it("two long relationship names that start alike address different histories", async () => {
	const prefix = "supplies_".repeat(7);
	const left = `${prefix}charged`;
	const right = `${prefix}received`;
	const choices = defineModel({
		...model,
		sources: {
			...model.sources,
			project: {
				...model.sources.project,
				joins: { [left]: many("item"), [right]: many("receipt") },
			},
		},
	});
	const rows = await sqlRelated(
		{
			...input,
			model: choices,
			measures: [
				{ join: left, measure: "item.gross" },
				{ join: right, measure: "receipt.collected" },
			],
		},
		read,
	);
	const result = await read.run(postgres.compile(sql`SELECT m1,m2 FROM (${rows}) a WHERE k2='a'`));
	expect(result.rows).toEqual([["99.99", "30.54"]]);
});

it("no unassigned or duplicate key counts as a valid result, even outside the first page", async () => {
	await db.exec("BEGIN; INSERT INTO project VALUES ('1',null,'Wind'), ('1','c','Clay again')");
	try {
		const rows = await sqlRelated(input, read);
		const result = await read.run(
			postgres.compile(sql`SELECT d1,invalid FROM (${rows}) a ORDER BY d1`),
		);
		expect(result.rows).toEqual([
			["Clay", true],
			["Clay again", true],
			["Lime", false],
			["Stone", false],
			["Wind", true],
		]);
	} finally {
		await db.exec("ROLLBACK");
	}
});

it("checks access before reading each history", async () => {
	const denied = defineModel({
		...model,
		sources: {
			...model.sources,
			item: {
				...model.sources.item,
				policy: { rules: [{ allow: "none" }] },
			},
		},
	});
	await expect(sqlRelated({ ...input, model: denied }, read)).rejects.toMatchObject({
		code: "PLAN_ASSERTION",
	});
});

it.each(["required", "locks"] as const)(
	"applies %s to every fact or refuses the whole operation",
	async (operation) => {
		const required = [
			{ on: "project", filter: { member: "project.name", op: "equals", values: ["Stone"] } },
		] as const;
		const scope = { [operation]: required };
		await expect(sqlRelated({ ...input, ...scope }, read)).rejects.toMatchObject({
			code: "LOCK_NOT_APPLICABLE",
		});
		const joins = {
			project: {
				relationship: "many_to_one",
				to: "project",
				on: [
					["org", "org"],
					["job", "code"],
				],
			},
		} as const;
		const linked = defineModel({
			...model,
			sources: {
				...model.sources,
				item: { ...model.sources.item, joins },
				receipt: { ...model.sources.receipt, joins },
			},
		});

		const rows = await sqlRelated({ ...input, ...scope, model: linked }, read);
		const result = await read.run(postgres.compile(sql`SELECT k2,m1,m2,unread FROM (${rows}) a`));
		expect(result.rows).toEqual([["a", "99.99", "30.54", false]]);
	},
);

it.each(["jobs", "assigned"])("checks storage across roles, including %s", async (second) => {
	const scales = defineModel({
		...model,
		sources: {
			...model.sources,
			project: {
				...model.sources.project,
				joins: { jobs: many("item"), assigned: many("item") },
			},
			item: {
				...model.sources.item,
				measures: { gross: money, whole: { ...money, numeric: { stored: "decimal", scale: 0 } } },
			},
		},
	});
	await expect(
		sqlRelated(
			{
				...input,
				model: scales,
				measures: [
					{ join: "jobs", measure: "item.gross" },
					{ join: second, measure: "item.whole" },
				],
			},
			read,
		),
	).rejects.toMatchObject({ code: "QUERY_INVALID" });
});

it("a parent identity can include fields whose names overlap all internal projections", async () => {
	const obj = defineModel({
		...model,
		sources: {
			...model.sources,
			project: {
				...model.sources.project,
				key: ["org", "code", "code"],
			},
		},
	});
	const rows = await sqlRelated({ ...input, model: obj, columns: ["code", "name", "code"] }, read);
	const result = await read.run(postgres.compile(sql`SELECT * FROM (${rows}) a WHERE k2='a'`));
	expect(result.rows).toEqual([
		["1", "a", "a", "a", "Stone", "a", "99.99", "30.54", "19.19", "11.51", false, false],
	]);
});

it("reports only the parent and selected histories of a composed statement", async () => {
	const rows = await sqlRelated(
		{ ...input, measures: [{ join: "jobs", measure: "item.net" }] },
		read,
	);
	expect(rows.sources).toEqual(["item", "project"]);
});
