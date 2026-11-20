import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createTable } from "../src/store/ddl";
import { type Field, TABLES, type TableDef } from "../src/store/schema";

type Tables = Record<string, TableDef>;
type Baseline = { release: string; tables: Tables };

/** The baseline file: written by `pnpm schema:baseline` from `TABLES`, stamped with its release. */
function baselineOf(json: unknown): Baseline {
	if (typeof json !== "object" || json === null || !("tables" in json))
		throw new Error("The baseline has no tables: run pnpm schema:baseline.");
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- written from TABLES by the script
	return json as Baseline;
}

const read = (path: string): unknown =>
	JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const baseline = baselineOf(read("fixtures/schema-baseline.json"));

/** This package's version, from its package.json. */
function versionOf(json: unknown): unknown {
	return typeof json === "object" && json !== null ? Reflect.get(json, "version") : undefined;
}

/** A column as a database holds it: its type, whether it may be null, and what older rows got. */
const sameField = (a: Field, b: Field) =>
	a.type === b.type && (a.nullable === true) === (b.nullable === true) && a.default === b.default;

/** Every unique key and index, by name, with everything that decides what it allows. */
const keysOf = (def: TableDef) => [
	...(def.unique ?? []).map(
		(u) => `unique ${u.name} (${u.fields.join(", ")}) where ${u.whereNull ?? "-"} is null`,
	),
	...(def.indexes ?? []).map((i) => `index ${i.name} (${i.fields.join(", ")})`),
];

/** The breaks within one table that is in both: changed or removed columns and keys, risky additions. */
function tableBreaks(table: string, old: TableDef, current: TableDef): string[] {
	const fields = Object.entries(old.fields).flatMap(([name, field]) => {
		const still = current.fields[name];
		if (still === undefined) return [`${table}.${name} was removed`];
		return sameField(field, still) ? [] : [`${table}.${name} changed`];
	});
	const added = Object.entries(current.fields)
		.filter(([name, f]) => !(name in old.fields) && f.nullable !== true && f.default === undefined)
		.map(([name]) => `${table}.${name} is required and has no default`);
	const before = keysOf(old);
	const now = keysOf(current);
	const keys = before
		.filter((k) => !now.includes(k))
		.map((k) => `${table}: ${k} was removed or changed`);
	const oldUnique = new Set((old.unique ?? []).map((u) => u.name));
	const newUnique = (current.unique ?? [])
		.filter((u) => !oldUnique.has(u.name))
		.map((u) => `${table}: unique ${u.name} is new, and rows already there may break it`);
	const primary =
		old.primaryKey.join(",") === current.primaryKey.join(",")
			? []
			: [`${table}: primary key changed`];
	return [...fields, ...added, ...keys, ...newUnique, ...primary];
}

/**
 * Every way the schema breaks the rule a release follows: a table, column, key or index that
 * was removed or changed (a column's type, nullability or default; a key's fields or condition),
 * a required column added without a default (rows already there would have no value for it),
 * or a unique key added to a table that already has rows. Adding tables, plain indexes, and
 * columns that are nullable or have a default is fine: `createTables` and `generate --diff`
 * add them to an older database.
 */
function breaks(before: Tables, now: Tables): string[] {
	return Object.entries(before).flatMap(([table, old]) => {
		const current = now[table];
		return current === undefined ? [`${table} was removed`] : tableBreaks(table, old, current);
	});
}

describe("the schema between releases", () => {
	it("only adds to the last release's: tables, indexes, and columns that are nullable or have a default", () => {
		expect(
			breaks(baseline.tables, TABLES),
			"A release must not break older databases. If this is meant (before 1.0 only), run pnpm schema:baseline.",
		).toEqual([]);
	});

	it("is checked against the release this package is", () => {
		// The published package's version: core is private and is never versioned itself.
		const version = versionOf(read("../../derive-dashboards/package.json"));
		expect(
			baseline.release,
			"Each release is the next one's baseline: release with pnpm version-packages, which runs pnpm schema:baseline.",
		).toBe(version);
	});

	it("names each kind of break", () => {
		const table: TableDef = {
			fields: {
				id: { type: "string" },
				note: { type: "string", nullable: true },
				kind: { type: "string", default: "user" },
			},
			primaryKey: ["id"],
			unique: [{ name: "one_open", fields: ["id"], whereNull: "note" }],
			indexes: [{ name: "by_note", fields: ["note"] }],
		};
		const changed: TableDef = {
			fields: {
				id: { type: "integer" },
				kind: { type: "string", default: "agent" },
				added: { type: "string" },
				fine: { type: "boolean", default: false },
			},
			primaryKey: ["id"],
			unique: [
				{ name: "one_open", fields: ["id"] },
				{ name: "one_kind", fields: ["kind"] },
			],
		};
		expect(breaks({ t: table, gone: table }, { t: changed })).toEqual([
			"t.id changed",
			"t.note was removed",
			"t.kind changed",
			"t.added is required and has no default",
			"t: unique one_open (id) where note is null was removed or changed",
			"t: index by_note (note) was removed or changed",
			"t: unique one_kind is new, and rows already there may break it",
			"gone was removed",
		]);
	});
});

describe("a column with a default", () => {
	const def = {
		fields: {
			id: { type: "string" },
			kind: { type: "string", default: "user" },
			on: { type: "boolean", default: false },
		},
		primaryKey: ["id"],
	} as const;

	it("is written NOT NULL DEFAULT, in each dialect's literals", () => {
		const [pg] = createTable("postgres", "t", def);
		const [lite] = createTable("sqlite", "t", def);
		expect(pg).toContain(`"kind" text NOT NULL DEFAULT 'user'`);
		expect(pg).toMatch(/"on" boolean NOT NULL DEFAULT false/u);
		expect(lite).toMatch(/"on" integer NOT NULL DEFAULT 0/u);
	});
});
