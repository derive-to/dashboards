import { defineModel } from "../src/index";
import type { DataRow } from "../src/oracle/index";

const newYork = (
	ambiguous: "earlier" | "later" | "exclude",
	nonexistent: "shift_forward" | "exclude",
) => ({ timestamp: { zone: "America/New_York", ambiguous, nonexistent } }) as const;

/**
 * Events around New York's 2026 clock changes, each stored three ways: as an instant (`at`),
 * as New York wall-clock time with no zone (`wall`), and as a calendar date (`day`).
 */
export const zoneModel = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {},
	sources: {
		event: {
			table: "event",
			in: "main",
			key: ["id"],
			time: "at",
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				at: { kind: "time", column: "at", storage: "timestamptz" },
				wallEarlier: { kind: "time", column: "wall", storage: newYork("earlier", "shift_forward") },
				wallLater: { kind: "time", column: "wall", storage: newYork("later", "shift_forward") },
				wallExclude: { kind: "time", column: "wall", storage: newYork("exclude", "exclude") },
				day: { kind: "time", column: "day", storage: "date" },
			},
		},
	},
});

/**
 * New York is UTC-4 (EDT) until 2026-11-01T06:00Z, then UTC-5 (EST); and UTC-5 until
 * 2026-03-08T07:00Z, then UTC-4. Local times in the comments are New York's.
 */
const event = (id: string, at: string, wall: string, day: string): DataRow => ({
	id,
	org_id: "o1",
	at,
	wall,
	day,
});

export const ZONE_ROWS = {
	event: [
		// Oct 31 23:30 EDT
		event("e1", "2026-11-01T03:30:00Z", "2026-10-31 23:30:00", "2026-11-01"),
		// the first 01:30, EDT
		event("e2", "2026-11-01T05:30:00Z", "2026-11-01 01:30:00", "2026-11-01"),
		// the second 01:30, EST
		event("e3", "2026-11-01T06:30:00Z", "2026-11-01 01:30:00", "2026-11-01"),
		// Nov 1 23:30 EST
		event("e4", "2026-11-02T04:30:00Z", "2026-11-01 23:30:00", "2026-11-02"),
		// 03:30 EDT; 02:30 never happened
		event("e5", "2026-03-08T07:30:00Z", "2026-03-08 02:30:00", "2026-03-08"),
		// Mar 7 23:59:59 EST
		event("e6", "2026-03-08T04:59:59Z", "2026-03-07 23:59:59", "2026-03-07"),
		// Every value malformed for its storage: no offset, an offset on a naive time, no such day.
		event("e7", "2026-11-01 01:30:00", "2026-11-01T01:30:00Z", "2026-02-30"),
	],
};
