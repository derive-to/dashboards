import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import { seed } from "./seed.ts";

/** The sample database: real Postgres (PGlite) in a folder next to the sample, seeded once. */
const DATA_DIR = join(import.meta.dirname, "..", ".data", "pg");

/** The day the fake data is generated around, so every run shows the same numbers. */
export const SEED_DAY = Date.UTC(2026, 10, 11, 12);

export async function openDatabase(): Promise<PGlite> {
	const fresh = !existsSync(DATA_DIR);
	mkdirSync(DATA_DIR, { recursive: true });
	const db = new PGlite(DATA_DIR);
	if (fresh) {
		await db.exec(foldFunctionSql());
		await seed(db, SEED_DAY);
	}
	return db;
}

/** Deletes the sample database folder; the next open seeds it again. */
export function resetDatabase(): void {
	rmSync(DATA_DIR, { recursive: true, force: true });
}
