import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { LEDGER, TABLES, type TableDef } from "@derive-dashboards/core";
import { PGlite } from "@electric-sql/pglite";
import { type DrizzleEntityClass, is } from "drizzle-orm";
import { PgTable, getTableConfig as pgConfig } from "drizzle-orm/pg-core";
import { getTableConfig as liteConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { run } from "../src/index";

const ignore = (_line: string): void => {};
const quiet = { out: ignore, err: ignore };

const HOST_TABLES = Object.entries(TABLES).filter(([name]) => name !== LEDGER);

/** What a table definition promises: its columns' nullability, its key, its indexes in order. */
function shapeOf(name: string, def: TableDef) {
	const nullable = Object.entries(def.fields).map(([n, f]) => [n, "nullable" in f]);
	const unique = (def.unique ?? []).map((u) => [u.name, true]);
	const plain = (def.indexes ?? []).map((i) => [i.name, false]);
	return { name, nullable, key: def.primaryKey, indexes: [...unique, ...plain] };
}

type DrizzleConfig = {
	name: string;
	columns: readonly { name: string; notNull: boolean }[];
	primaryKeys: readonly { columns: readonly { name: string }[] }[];
	indexes: readonly { config: { name?: string; unique?: boolean } }[];
};

/** A generated module's export by name. */
function exported(module: unknown, name: string): unknown {
	return typeof module === "object" && module !== null ? Reflect.get(module, name) : undefined;
}

/** A generated module's table, checked to be a Drizzle table of that dialect. */
function tableIn<C extends DrizzleEntityClass<unknown>>(
	module: unknown,
	name: string,
	kind: C,
): InstanceType<C> {
	const value = exported(module, name);
	if (!is(value, kind)) throw new Error(`The generated module has no table "${name}".`);
	return value;
}

/** The same, read back from a generated Drizzle table. */
function drizzleShape(config: DrizzleConfig) {
	return {
		name: config.name,
		nullable: config.columns.map((c) => [c.name, !c.notNull]),
		key: config.primaryKeys[0]?.columns.map((c) => c.name),
		indexes: config.indexes.map((i) => [i.config.name, i.config.unique === true]),
	};
}

describe("generate", () => {
	/** Generated files live beside the tests, so their imports resolve from this package. */
	const here = join(import.meta.dirname, ".generated");
	const write = (args: string[], out: string) =>
		run(["generate", ...args, "--out", out], { ...quiet, cwd: here });

	it("writes Drizzle tables with every key and index, for drizzle-kit to migrate", async () => {
		await mkdir(here, { recursive: true });
		expect(await write(["--orm", "drizzle"], "pg.ts")).toBe(0);
		expect(await write(["--orm", "drizzle", "--dialect", "sqlite"], "lite.ts")).toBe(0);
		const pg: unknown = await import(join(here, "pg.ts"));
		const lite: unknown = await import(join(here, "lite.ts"));
		expect(exported(pg, LEDGER)).toBeUndefined();
		for (const [name, def] of HOST_TABLES) {
			expect(drizzleShape(pgConfig(tableIn(pg, name, PgTable)))).toEqual(shapeOf(name, def));
			expect(drizzleShape(liteConfig(tableIn(lite, name, SQLiteTable)))).toEqual(
				shapeOf(name, def),
			);
		}
	});

	it("writes the SQL migrate runs, which a database accepts, and Kysely types", async () => {
		expect(await write(["--orm", "sql"], "dd.sql")).toBe(0);
		const fresh = new PGlite();
		await fresh.exec(await readFile(join(here, "dd.sql"), "utf8"));
		const tables = await fresh.query<{ name: string }>(
			"SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
		);
		expect(tables.rows.map((r) => r.name)).toEqual(HOST_TABLES.map(([n]) => n).toSorted());
		await fresh.close();
		expect(await write(["--orm", "kysely"], "k.ts")).toBe(0);
		expect(await readFile(join(here, "k.ts"), "utf8")).toContain(
			"\t\tcurrent_version: number | null;",
		);
		expect(await write(["--orm", "prisma"], "p.ts")).toBe(2);
	});
});
