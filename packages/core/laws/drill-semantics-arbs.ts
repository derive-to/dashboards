import * as fc from "fast-check";
import {
	defineModel,
	markedRows,
	type Principal,
	type ResultRows,
	type WireQuery,
} from "../src/index";
import { type DataRow, evaluate, OracleError } from "../src/oracle/index";
import { drillModel } from "../src/query/drill/internal";

/**
 * Each kind of number lists the rows behind it (Rules, section 2), checked against the oracle
 * for generated rows: an average, min, max and percentile list the rows with a value, whether or
 * not their field may be shown; a line's own filter narrows its rows; a distinct count lists
 * its values, never "not set"; a ratio's flag on a field that compares without case marks the
 * rows its numerator counts; the period before lists its own rows; the time windows hold in a
 * zone with a daylight-saving change; a searched Breakdown's Other is the searched rows left
 * out; and a path never fixes one field twice.
 */

export const model = drillModel(
	defineModel({
		version: 1,
		sources: {
			item: {
				table: "item",
				in: "main",
				key: ["id"],
				time: "at",
				measures: {
					count: { kind: "count", merge: "sum" },
					avgN: { kind: "avg", of: "n", numeric: "float", merge: "none" },
					minN: { kind: "min", of: "n", numeric: "float", merge: "min" },
					maxN: { kind: "max", of: "n", numeric: "float", merge: "max" },
					p90N: { kind: "percentile", of: "n", p: 90, merge: "none" },
					withN: {
						kind: "count",
						where: { member: "item.n", op: "set", values: [] },
						merge: "sum",
					},
					avgH: { kind: "avg", of: "h", numeric: "float", merge: "none" },
					withH: {
						kind: "count",
						where: { member: "item.h", op: "set", values: [] },
						merge: "sum",
					},
					people: { kind: "count", distinct: "who", merge: "none" },
					won: {
						kind: "count",
						where: { member: "item.c", op: "equals", values: ["X"] },
						merge: "sum",
					},
					rate: { kind: "ratio", numerator: "won", denominator: "count", merge: "none" },
				},
				dimensions: {
					s: { kind: "string", column: "s", collation: "binary" },
					c: { kind: "string", column: "c", collation: "ci" },
					n: { kind: "number", column: "n" },
					h: { kind: "number", column: "h", hidden: true },
					who: { kind: "string", column: "who", collation: "binary" },
					at: { kind: "time", column: "at", storage: "text_parseable" },
				},
			},
		},
	}),
);

export const principal: Principal = { channel: "user", viewer: { id: "u1" } };
export const NOW = new Date(Date.UTC(2026, 10, 11));
const ZONES = ["UTC", "America/New_York"] as const;

export const rowArb = fc.record({
	s: fc.constantFrom("ab", "abc", "b", "bc", "c", null),
	c: fc.constantFrom("x", "X", "y", null),
	n: fc.constantFrom(1, 2, 7, null),
	h: fc.constantFrom(3, null),
	who: fc.constantFrom("u1", "u2", null),
	day: fc.integer({ min: 1, max: 9 }),
	hour: fc.integer({ min: 0, max: 23 }),
});

export type Drawn1 = typeof rowArb extends fc.Arbitrary<infer R> ? R : never;

export const dataOf = (drawn: readonly Drawn1[]) => ({
	item: drawn.map(
		(r, i): DataRow => ({
			id: `i${i}`,
			s: r.s,
			c: r.c,
			n: r.n,
			h: r.h,
			who: r.who,
			at: `2026-11-0${r.day}T${String(r.hour).padStart(2, "0")}:00:00Z`,
		}),
	),
});

export const calendarOf = (zone: string) => ({
	timezone: zone,
	weekStart: 1 as const,
	fiscalYearStartMonth: 1,
});

export function answer(
	data: ReturnType<typeof dataOf>,
	query: WireQuery,
	zone: string,
): ResultRows | undefined {
	try {
		return markedRows(
			query,
			evaluate({ model, data, query, principal, now: NOW, calendar: calendarOf(zone) }),
		);
	} catch (error) {
		if (error instanceof OracleError) return undefined;
		throw error;
	}
}

export const num = (cell: unknown) =>
	typeof cell === "object" && cell !== null && "v" in cell ? Number(cell.v) : Number(cell ?? 0);

const LINES = [
	"count",
	"avgN",
	"minN",
	"maxN",
	"p90N",
	"withN",
	"avgH",
	"withH",
	"people",
	"won",
	"rate",
];
/** Each line, and the line whose value is its item count. */
export const COUNTED: Readonly<Record<string, string>> = Object.freeze({
	m1: "m1",
	m2: "m6",
	m3: "m6",
	m4: "m6",
	m5: "m6",
	m7: "m8",
	m10: "m10",
	m12: "m12",
});

export const tileArb = fc
	.record({
		zone: fc.constantFrom(...ZONES),
		grain: fc.boolean(),
		by: fc.constantFrom("item.s", "item.c"),
	})
	.map((r): { tile: WireQuery; zone: string } => ({
		zone: r.zone,
		tile: {
			kind: "aggregate",
			source: "item",
			measures: [
				...LINES.map((m, i) => ({ id: `m${i + 1}` as const, measure: `item.${m}` })),
				// The same measure twice, apart by the line's own filter.
				{
					id: "m12",
					measure: "item.count",
					filter: { member: "item.s", op: "contains", values: ["b"] },
				},
			],
			dimensions: [{ id: "d1", member: r.by }],
			time: {
				dimension: "item.at",
				range: { from: "2026-11-02", to: "2026-11-09" },
				compare: "previous_period",
				...(r.grain ? { grain: "day" as const } : {}),
			},
		},
	}));
