import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Field, TABLES, type TableDef } from "../src/store/schema";

type Tables = Record<string, TableDef>;

/** The baseline file, as the tables it records: written by `pnpm schema:baseline` from `TABLES`. */
function tablesOf(json: unknown): Tables {
	if (typeof json !== "object" || json === null) throw new Error("The baseline is not an object.");
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- written from TABLES by the script
	return json as Tables;
}

const baseline = tablesOf(
	JSON.parse(readFileSync(new URL("fixtures/schema-baseline.json", import.meta.url), "utf8")),
);

const sameField = (a: Field, b: Field) =>
	a.type === b.type && (a.nullable === true) === (b.nullable === true);

const names = (def: TableDef) => [
	...(def.unique ?? []).map((u) => `unique ${u.name} (${u.fields.join(", ")})`),
	...(def.indexes ?? []).map((i) => `index ${i.name} (${i.fields.join(", ")})`),
];

/**
 * Every way the schema breaks the rule a release follows: a table, column, key or index that
 * was removed or changed, or a required column added without a default (rows already there
 * would have no value for it). Adding tables, keys, indexes, and columns that are nullable or
 * have a default is fine: `createTables` and `generate --diff` add them to an older database.
 */
function breaks(before: Tables, now: Tables): string[] {
	return Object.entries(before).flatMap(([table, old]) => {
		const current = now[table];
		if (current === undefined) return [`${table} was removed`];
		const fields = Object.entries(old.fields).flatMap(([name, field]) => {
			const still = current.fields[name];
			if (still === undefined) return [`${table}.${name} was removed`];
			return sameField(field, still) ? [] : [`${table}.${name} changed`];
		});
		const added = Object.entries(current.fields)
			.filter(
				([name, f]) => !(name in old.fields) && f.nullable !== true && f.default === undefined,
			)
			.map(([name]) => `${table}.${name} is required and has no default`);
		const keys = names(old)
			.filter((k) => !names(current).includes(k))
			.map((k) => `${table}: ${k} was removed or changed`);
		const primary =
			old.primaryKey.join(",") === current.primaryKey.join(",")
				? []
				: [`${table}: primary key changed`];
		return [...fields, ...added, ...keys, ...primary];
	});
}

describe("the schema between releases", () => {
	it("only adds to the baseline: tables, keys, and columns that are nullable or have a default", () => {
		expect(
			breaks(baseline, TABLES),
			"A release must not break older databases. If this is meant (before 1.0 only), run pnpm schema:baseline.",
		).toEqual([]);
	});

	it("names each kind of break", () => {
		const table: TableDef = {
			fields: { id: { type: "string" }, note: { type: "string", nullable: true } },
			primaryKey: ["id"],
			indexes: [{ name: "by_note", fields: ["note"] }],
		};
		const changed: TableDef = {
			fields: {
				id: { type: "integer" },
				added: { type: "string" },
				fine: { type: "boolean", default: false },
			},
			primaryKey: ["id"],
		};
		expect(breaks({ t: table, gone: table }, { t: changed })).toEqual([
			"t.id changed",
			"t.note was removed",
			"t.added is required and has no default",
			"t: index by_note (note) was removed or changed",
			"gone was removed",
		]);
	});
});
