import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { postgres, sqlRelated } from "../src/engine/index";
import { sql } from "../src/engine/sql";
import { defineModel } from "../src/index";

const db = new PGlite();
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
	await db.exec(`CREATE TABLE project(org text, code text, name text);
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
it("refuses a measure on the wrong side, approximate arithmetic and undefined relationships", async () => {
	for (const line of [
		{ join: "jobs", measure: "receipt.collected" },
		{ join: "paid", measure: "receipt.approximate" },
		{ join: "none", measure: "item.gross" },
	]) {
		await expect(sqlRelated({ ...input, measures: [line] }, read)).rejects.toThrow();
	}
});
