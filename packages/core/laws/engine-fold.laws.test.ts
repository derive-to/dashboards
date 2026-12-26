import { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FOLD_FUNCTION, foldFunctionSql, tableOnlyFoldFunctionSql } from "../src/engine/index";
import { fold } from "../src/index";
import { foldingPairs } from "../src/value/casefold";

/** The earlier function under its own name, to stand beside the one in use. */
const BEFORE = "fold_before";
const beforeDdl = tableOnlyFoldFunctionSql().replace(FOLD_FUNCTION, BEFORE);

const planOf = async (db: PGlite, query: string) => {
	const { rows } = await db.query<{ "QUERY PLAN": string }>(
		`EXPLAIN (VERBOSE, COSTS OFF) ${query}`,
	);
	return rows.map((row) => row["QUERY PLAN"]).join("\n");
};

describe("the fold function in Postgres", () => {
	let db: PGlite;
	beforeAll(async () => {
		db = new PGlite();
		await db.exec(foldFunctionSql());
		await db.exec(beforeDdl);
	});
	afterAll(() => db.close());

	it("takes the shortcut for ASCII and for no other code point", async () => {
		const { rows } = await db.query(`
			SELECT count(*)::int AS seen,
				count(*) FILTER (WHERE (octet_length(c) = char_length(c)) <> (p < 128))::int AS wrong
			FROM (SELECT p, chr(p) AS c FROM generate_series(1, 1114111) p WHERE p NOT BETWEEN 55296 AND 57343) points`);
		expect(rows).toEqual([{ seen: 1114111 - 2048, wrong: 0 }]);
	});

	it("folds ASCII, and every code point near one the table changes, as the function before it did", async () => {
		const changed = foldingPairs().flatMap(([from, to]) => [from - 1, from, from + 1, to]);
		const ascii = Array.from({ length: 127 }, (_, i) => i + 1);
		// Alone, after an ASCII capital, and before a combining accent.
		const { rows } = await db.query(
			`SELECT count(*)::int AS differ
			FROM (SELECT DISTINCT chr(p) AS c FROM unnest($1::int[]) p) points,
				LATERAL (VALUES (c), ('A' || c), (c || U&'\\0301')) forms(t)
			WHERE ${FOLD_FUNCTION}(t) IS DISTINCT FROM ${BEFORE}(t)`,
			[[...ascii, ...changed]],
		);
		expect(rows).toEqual([{ differ: 0 }]);
	});

	it("folds any text as the oracle does", async () => {
		const tricky = fc.constantFrom(
			...Array.from("aAzZ09 _'\u0301kK\u212AsS\u017F\u1E9E\u03C2\u01C5\u0130\uAB70\u{10400}"),
		);
		const texts = fc.sample(fc.string({ unit: tricky, maxLength: 12 }), { numRuns: 2000, seed: 1 });
		const { rows } = await db.query<{ folded: string[] }>(
			`SELECT array_agg(${FOLD_FUNCTION}(t) ORDER BY i) AS folded FROM unnest($1::text[]) WITH ORDINALITY u(t, i)`,
			[["", ...texts]],
		);
		expect(rows[0]?.folded).toEqual(["", ...texts].map((text) => fold(text)));
	});

	it("keeps null null, and is written into the query it is called from", async () => {
		const { rows } = await db.query(`SELECT ${FOLD_FUNCTION}(NULL) AS folded`);
		expect(rows).toEqual([{ folded: null }]);
		const plan = await planOf(db, `SELECT ${FOLD_FUNCTION}(t) FROM (VALUES ('A'), ('B')) v(t)`);
		expect(plan).toContain("octet_length");
		expect(plan).not.toContain(FOLD_FUNCTION);
	});
});

describe("a database that stores bytes as they come", () => {
	it("folds as it did before, since counting characters tells it nothing", async () => {
		const first = new PGlite();
		await first.exec("CREATE DATABASE plain ENCODING 'SQL_ASCII' LOCALE 'C' TEMPLATE template0");
		const db = new PGlite({ loadDataDir: await first.dumpDataDir(), database: "plain" });
		await first.close();
		await db.exec(foldFunctionSql());
		await db.exec(beforeDdl);
		const { rows } = await db.query(
			`SELECT current_setting('server_encoding') AS stored,
				count(*) FILTER (WHERE octet_length(t) <> char_length(t))::int AS told_apart,
				count(*) FILTER (WHERE ${FOLD_FUNCTION}(t) IS DISTINCT FROM ${BEFORE}(t))::int AS differ
			FROM unnest($1::text[]) t`,
			[["Team 7", "\u00C9QUIPE 7", "\u00E9quipe", "\u03A3\u212A"]],
		);
		expect(rows).toEqual([{ stored: "SQL_ASCII", told_apart: 0, differ: 0 }]);
		await db.close();
	}, 60_000);
});

describe("replacing the function under an index built with the one before", () => {
	const find = `SELECT id FROM team WHERE ${FOLD_FUNCTION}(name) = 'équipe 7'`;

	it("the next connection answers from the same index, going forward and back", async () => {
		const first = new PGlite();
		await first.exec(tableOnlyFoldFunctionSql());
		await first.exec(`CREATE TABLE team (id int, name text);
			INSERT INTO team SELECT g, CASE WHEN g % 2 = 0 THEN 'Team ' ELSE 'ÉQUIPE ' END || g FROM generate_series(1, 5000) g;
			CREATE INDEX team_name ON team (${FOLD_FUNCTION}(name)); ANALYZE team;`);
		await first.exec(foldFunctionSql());
		const second = new PGlite({ loadDataDir: await first.dumpDataDir() });
		await first.close();
		expect(await planOf(second, find)).toContain("team_name");
		expect((await second.query(find)).rows).toEqual([{ id: 7 }]);
		await second.exec(tableOnlyFoldFunctionSql());
		const third = new PGlite({ loadDataDir: await second.dumpDataDir() });
		await second.close();
		expect(await planOf(third, find)).toContain("team_name");
		expect((await third.query(find)).rows).toEqual([{ id: 7 }]);
		await third.close();
	}, 60_000);
});
