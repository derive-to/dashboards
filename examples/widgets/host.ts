import type { PGlite } from "@electric-sql/pglite";
import { postgresConnection, postgresStore } from "derive-dashboards";

// What every host has: its database, read by the library's engine and holding its tables.

/** The sample's one person. A real host builds the viewer from its own session. */
const viewer = { id: "sample", roles: ["editor"], tenant: {} };

export const storeOf = (db: PGlite) =>
	postgresStore({
		run: async (text, params) => (await db.query<Record<string, unknown>>(text, [...params])).rows,
		transaction: (fn) =>
			db.transaction((tx) =>
				fn(
					async (text, params) => (await tx.query<Record<string, unknown>>(text, [...params])).rows,
				),
			),
	});

const connectionOf = (db: PGlite) =>
	postgresConnection({
		run: async (text, params) =>
			(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		transaction: (fn) =>
			db.transaction((tx) =>
				fn(
					async (text, params) =>
						(await tx.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
				),
			),
	});

/** What the four samples share of their server: only the model, the kinds and the dashboard differ. */
export const hostOf = (db: PGlite, app: string) => ({
	basePath: `/api/${app}`,
	database: storeOf(db),
	connections: { main: connectionOf(db) },
	secret: `a secret for the ${app} sample, and no other`,
	viewer: () => viewer,
	access: { can: () => true },
	trustedOrigins: ["http://127.0.0.1:47330"],
});
