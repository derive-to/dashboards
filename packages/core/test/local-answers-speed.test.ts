import { it } from "vitest";
import { defineModel, type WireQuery } from "../src/index";
import { answerLocally, type Slice, type SliceRows } from "../src/local/slice";
import { Temporal } from "../src/time/temporal";

// Spike measure, not a law: how long one pick takes to answer a tab's tiles from slices of
// growing size, in this process. Runs only with LOCAL_SPEED set.

const model = defineModel({
	version: 1,
	sources: {
		t: {
			table: "t",
			in: "main",
			key: ["id"],
			time: "createdAt",
			measures: {
				count: { kind: "count", merge: "sum" },
				cost: { kind: "sum", of: "cost", numeric: { scale: 2, stored: "decimal" }, merge: "sum" },
				wait: { kind: "sum", of: "wait", numeric: "float", merge: "sum" },
			},
			dimensions: {
				channel: { kind: "string", column: "channel", collation: "binary" },
				team: { kind: "string", column: "team", collation: "binary" },
				agent: { kind: "string", column: "agent", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
	},
});

const NOW = Temporal.Instant.from("2026-11-11T15:30:00Z");
const CALENDAR = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const SLICE: Slice = {
	source: "t",
	clock: "t.createdAt",
	fields: ["t.channel", "t.team", "t.agent"],
	columns: [{ measure: "t.count" }, { measure: "t.cost" }, { measure: "t.wait" }],
	range: { from: "2026-08-13T00:00:00Z", to: "2026-11-11T15:30:00Z" },
};

/** A slice of `agents` agents over 90 days, 4 channels and 3 teams: every group present. */
function rowsOf(agents: number): SliceRows {
	const rows: Record<string, string | number | null>[] = [];
	const start = Date.parse("2026-08-13T00:00:00Z");
	for (let d = 0; d < 91; d++)
		for (const channel of ["Email", "Chat", "Phone", "Social"])
			for (const team of ["a", "b", "c"])
				for (let a = 0; a < agents; a++)
					rows.push({
						k: rows.length,
						t: start + d * 86_400_000,
						f0: channel,
						f1: team,
						f2: `agent ${a}`,
						c0: String(1 + ((d * 7 + a) % 13)),
						c1: (((d + a) % 97) * 1.25).toFixed(2),
						c2: ((d * 31 + a) % 600) + 0.5,
					});
	return { slice: SLICE, calendar: CALENDAR, rows, narrowed: new Map() };
}

const range = { last: 30, unit: "day" as const, includeCurrent: true };
const time = (grain?: "day" | "week") => ({
	dimension: "t.createdAt",
	...(grain === undefined ? {} : { grain }),
	range,
});
/** A tab's tiles: a number, a trend, two splits, a top list and a table. */
const TILES: WireQuery[] = [
	{ kind: "aggregate", source: "t", measures: [{ id: "m1", measure: "t.count" }], time: time() },
	{
		kind: "aggregate",
		source: "t",
		measures: [
			{ id: "m1", measure: "t.count" },
			{ id: "m2", measure: "t.cost" },
		],
		time: time("day"),
	},
	{
		kind: "aggregate",
		source: "t",
		measures: [{ id: "m1", measure: "t.count" }],
		dimensions: [{ id: "d1", member: "t.channel" }],
		time: time("week"),
	},
	{
		kind: "aggregate",
		source: "t",
		measures: [{ id: "m1", measure: "t.wait" }],
		dimensions: [{ id: "d1", member: "t.team" }],
		time: time(),
		total: true,
	},
	{
		kind: "aggregate",
		source: "t",
		measures: [{ id: "m1", measure: "t.count" }],
		dimensions: [{ id: "d1", member: "t.agent" }],
		time: time(),
		order: [{ by: "m1", dir: "desc" }],
		limit: 10,
		other: true,
	},
	{
		kind: "aggregate",
		source: "t",
		measures: [
			{ id: "m1", measure: "t.count" },
			{ id: "m2", measure: "t.cost" },
		],
		dimensions: [
			{ id: "d1", member: "t.agent" },
			{ id: "d2", member: "t.channel" },
		],
		time: time(),
	},
];
const PICK = [{ member: "t.channel", op: "in" as const, values: ["Email", "Chat"] }];

it.skipIf(!process.env.LOCAL_SPEED)(
	"times one pick over a tab's tiles",
	async () => {
		for (const agents of [14, 55, 275]) {
			const slice = rowsOf(agents);
			const run = () =>
				Promise.all(
					TILES.map((query) => answerLocally({ model, slice, query, picked: PICK, now: NOW })),
				);
			await run();
			const times: number[] = [];
			for (let i = 0; i < 5; i++) {
				const t0 = performance.now();
				await run();
				times.push(performance.now() - t0);
			}
			times.sort((a, b) => a - b);
			console.log(
				`slice rows ${slice.rows.length}: one pick, 6 tiles, median ${times[2]?.toFixed(1)} ms`,
			);
		}
	},
	300_000,
);
