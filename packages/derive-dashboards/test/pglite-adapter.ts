import type { PGlite } from "@electric-sql/pglite";
import { postgresStore } from "../src/index";

/** The store over PGlite, as a host would write it for its own driver. */
export const pgliteAdapter = (db: PGlite) =>
	postgresStore({
		run: async (text, params) => (await db.query<Record<string, unknown>>(text, [...params])).rows,
		transaction: (fn) =>
			db.transaction((tx) =>
				fn(
					async (text, params) => (await tx.query<Record<string, unknown>>(text, [...params])).rows,
				),
			),
	});
