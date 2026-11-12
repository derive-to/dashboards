// Acme Tasks: a sample host with fake data. It builds a Postgres database in memory, fills it
// with a made-up project tool's tables, and answers one dashboard's tiles as three viewers.
//
//   pnpm --filter example-acme start

import type { Cell, Principal, ReadSession } from "@derive-dashboards/core";
import { foldFunctionSql, runQuery } from "@derive-dashboards/core/engine";
import { PGlite } from "@electric-sql/pglite";
import { DASHBOARD } from "./dashboard.ts";
import { acmeModel } from "./model.ts";
import { seed } from "./seed.ts";

const NOW_MS = Date.UTC(2026, 10, 11, 12);
/** The engine takes `now` in microseconds since the epoch. */
const NOW = NOW_MS * 1000;
const CALENDAR = { timezone: "America/New_York", weekStart: 1, fiscalYearStartMonth: 1 } as const;

const VIEWERS: Record<string, Principal> = {
	"Ada, an admin at Acme": {
		channel: "user",
		viewer: { id: "acme-u0", tenant: { org: "acme" }, roles: ["admin"] },
	},
	"Grace, on Acme's design team": {
		channel: "user",
		viewer: { id: "acme-u3", tenant: { org: "acme" }, roles: [], attributes: { team: "design" } },
	},
	"Hal, an admin at Globex": {
		channel: "user",
		viewer: { id: "globex-u0", tenant: { org: "globex" }, roles: ["admin"] },
	},
};

function session(db: PGlite): ReadSession {
	return {
		async run(statement) {
			const result = await db.query<Cell[]>(statement.text, [...statement.params], {
				rowMode: "array",
			});
			return { columns: [], rows: result.rows };
		},
	};
}

const show = (cell: Cell): string | number | boolean | null =>
	cell !== null && typeof cell === "object" ? cell.v : cell;

async function main(): Promise<void> {
	const db = new PGlite();
	await db.exec(foldFunctionSql());
	await seed(db, NOW_MS);
	for (const [who, principal] of Object.entries(VIEWERS)) {
		console.log(`\n=== ${who} ===`);
		for (const tile of DASHBOARD) {
			const input = {
				model: acmeModel,
				query: tile.query,
				principal,
				now: NOW,
				calendar: CALENDAR,
			};
			const answer = await runQuery(input, session(db));
			console.log(`\n${tile.title}`);
			const table = (rows: readonly (readonly Cell[])[]) =>
				rows.map((row) => row.map((cell) => show(cell)));
			console.table(table(answer.rows));
			if (answer.other !== undefined) console.log("Other:", table(answer.other));
			if (answer.totals !== undefined) console.log("Total:", table(answer.totals));
		}
	}
	await db.close();
}

await main();
