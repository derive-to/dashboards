import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	breakdownQuery,
	composeDrill,
	countQuery,
	drillModel,
	limitedDimensions,
	population,
	rankQuery,
	rowSelection,
	segmentCuts,
} from "../src/engine/index";
import {
	type Drill,
	defineModel,
	markedRows,
	type Principal,
	type ResultRows,
	resolveRange,
	resultColumns,
	type WireQuery,
} from "../src/index";
import { type DataRow, evaluate, OracleError } from "../src/oracle/index";

/**
 * The list is the number: for every row of an answer (a group of text, text without case, a
 * number, a bucket, no value, a time point, Other of a limit or of a field's own limit, and a
 * total), the drill into each line lists exactly as many items as the line counts (its own
 * filter and `where` applied, a ratio's denominator's), and its Breakdown's total is the row's
 * own value of every line that adds up.
 */

const model = drillModel(
	defineModel({
		version: 1,
		sources: {
			team: {
				table: "team",
				in: "main",
				key: ["id"],
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
			},
			item: {
				table: "item",
				in: "main",
				key: ["id"],
				time: "at",
				joins: { team: { to: "team", on: [["team_id", "id"]], relationship: "many_to_one" } },
				measures: {
					count: { kind: "count", merge: "sum" },
					amount: {
						kind: "sum",
						of: "amount",
						numeric: { scale: 0, stored: "minor_units" },
						merge: "sum",
					},
					big: {
						kind: "count",
						where: { member: "item.n", op: "gt", values: [1] },
						merge: "sum",
					},
					open: {
						kind: "count",
						where: { member: "item.s", op: "notEquals", values: ["c"] },
						merge: "sum",
					},
					rate: { kind: "ratio", numerator: "big", denominator: "open", merge: "none" },
				},
				dimensions: {
					s: { kind: "string", column: "s", collation: "binary" },
					c: { kind: "string", column: "c", collation: "ci" },
					n: { kind: "number", column: "n" },
					size: {
						kind: "bucket",
						of: "amount",
						edges: [10, 100],
						labels: ["small", "medium", "large"],
					},
					at: { kind: "time", column: "at", storage: "text_parseable" },
				},
			},
		},
	}),
);

const principal: Principal = { channel: "user", viewer: { id: "u1" } };
const calendar = { timezone: "UTC", weekStart: 1 as const, fiscalYearStartMonth: 1 };
const NOW = new Date(Date.UTC(2026, 10, 11));
const clock = { now: NOW, calendar, quantumSeconds: 60 };

const rowArb = fc.record({
	s: fc.constantFrom("a", "b", "c", null),
	c: fc.constantFrom("x", "X", "y", null),
	n: fc.constantFrom(1, 2, 3, null),
	amount: fc.constantFrom(0, 5, 50, 500, null),
	team_id: fc.constantFrom("t1", "t2", "t9", null),
	day: fc.integer({ min: 1, max: 9 }),
});

const DIMS = ["item.s", "item.c", "item.n", "item.size", "item.team.name"];

const queryArb = fc
	.record({
		dims: fc.subarray(DIMS, { maxLength: 2 }),
		grain: fc.boolean(),
		cut: fc.constantFrom("none", "limit", "segment"),
		filtered: fc.boolean(),
	})
	.map(
		(r): WireQuery => ({
			kind: "aggregate",
			source: "item",
			measures: [
				{ id: "m1", measure: "item.count" },
				{ id: "m2", measure: "item.amount" },
				{ id: "m3", measure: "item.big" },
				{ id: "m4", measure: "item.open" },
				{ id: "m5", measure: "item.rate" },
			],
			dimensions: r.dims.map((member, i) => ({
				id: `d${i + 1}` as const,
				member,
				...(r.cut === "segment" && i === 0 ? { limit: 1, other: true } : {}),
			})),
			time: {
				dimension: "item.at",
				range: { from: "2026-11-02", to: "2026-11-08" },
				...(r.grain ? { grain: "day" as const } : {}),
			},
			...(r.filtered ? { filters: { member: "item.n", op: "notEquals", values: [3] } } : {}),
			...(r.cut === "limit" ? { limit: 1, other: true } : {}),
			total: true,
		}),
	);

function dataOf(drawn: readonly (typeof rowArb extends fc.Arbitrary<infer R> ? R : never)[]) {
	const item: DataRow[] = drawn.map((r, i) => ({
		id: `i${i}`,
		s: r.s,
		c: r.c,
		n: r.n,
		amount: r.amount,
		team_id: r.team_id,
		at: `2026-11-0${r.day}T10:00:00Z`,
	}));
	const team: DataRow[] = [
		{ id: "t1", name: "Core" },
		{ id: "t2", name: null },
	];
	return { item, team };
}

/** An answer in the server's one layout, or undefined when the oracle refuses the query. */
function answer(data: ReturnType<typeof dataOf>, query: WireQuery): ResultRows | undefined {
	try {
		const out = evaluate({ model, data, query, principal, now: NOW, calendar });
		return markedRows(query, out);
	} catch (error) {
		if (error instanceof OracleError) return undefined;
		throw error;
	}
}

const text = (cell: unknown) => JSON.stringify(cell ?? null);
/** A count or sum as a number, an exact one from its digits. */
const num = (cell: unknown) =>
	typeof cell === "object" && cell !== null && "v" in cell ? Number(cell.v) : Number(cell ?? 0);

/** What each dimension's own limit kept, as the engine reports it (`Ran.cuts`), by the oracle. */
function cutsOf(data: ReturnType<typeof dataOf>, query: WireQuery) {
	const kept = new Map(
		limitedDimensions(query).map((i) => [
			i,
			(answer(data, rankQuery(query, i)) ?? []).map((r) => r[0] ?? null),
		]),
	);
	// The rank query's cells are plain values: it groups by one field and draws no marks.
	return segmentCuts(query, kept as Map<number, (string | number | boolean | null)[]>);
}

/** The tile's resolved range, as the server pins it when it draws the answer. */
function spanOf(tile: WireQuery) {
	const span = tile.time === undefined ? undefined : resolveRange(tile.time.range, 0, calendar);
	return span === undefined ? {} : { span };
}

/** How many rows a drill on one line lists, by the oracle. */
function itemCount(data: ReturnType<typeof dataOf>, set: WireQuery, drill: Drill): number {
	return num(answer(data, countQuery(population(model, set, drill)))?.[0]?.[0]);
}

/**
 * A ratio's numerator, two ways: the rows its "Only" filter lists, and the rows its flag marks
 * (the numerator's `where` as an expression of the row) are the same rows.
 */
function checkNumerator(data: ReturnType<typeof dataOf>, set: WireQuery, drill: Drill) {
	const only = num(answer(data, countQuery(population(model, set, drill, true)))?.[0]?.[0]);
	const rows = population(model, set, drill);
	const flagged = { member: "item.dd_flag_rate", op: "equals" as const, values: [true] };
	const filters = rows.filters === undefined ? flagged : { all: [rows.filters, flagged] };
	expect(num(answer(data, countQuery({ ...rows, filters }))?.[0]?.[0])).toBe(only);
}

/** A line's value in a row, by its column id. */
const valueAt = (tile: WireQuery, row: ResultRows[number], id: string) =>
	num(row[resultColumns(model, tile).findIndex((c) => c.id === id)]);

/**
 * Each line's drill lists as many rows as the line counts: a count's own rows, a count with a
 * `where` only the rows it keeps, a ratio its denominator's. Each additive line's Breakdown
 * adds up to the row's value.
 */
function checkRow(data: ReturnType<typeof dataOf>, tile: WireQuery, row: ResultRows[number]) {
	const drawn = {
		columns: resultColumns(model, tile),
		rows: answer(data, tile) ?? [],
		calendar,
		cuts: cutsOf(data, tile),
		limited: tile.limit !== undefined && tile.other === true,
	};
	const picked = rowSelection({ ...drawn, ...spanOf(tile) }, row);
	if ("refused" in picked) return false;
	const { steps } = picked.selection;
	const drilled = (measure: string) => {
		const drill: Drill = { steps, measure };
		return { drill, set: composeDrill({ model, query: tile, drill, readable: () => true, clock }) };
	};
	for (const [line, counts] of [
		["m1", "m1"],
		["m3", "m3"],
		["m5", "m4"],
	] as const) {
		const { drill, set } = drilled(line);
		expect(itemCount(data, set, drill), `${line} items of ${text(row)}`).toBe(
			valueAt(tile, row, counts),
		);
	}
	const ratio = drilled("m5");
	checkNumerator(data, ratio.set, ratio.drill);
	const member = DIMS.find((d) => !(tile.dimensions ?? []).some((x) => x.member === d)) ?? "item.s";
	for (const line of ["m2", "m3"] as const) {
		const { drill, set } = drilled(line);
		const broken = answer(data, {
			...breakdownQuery(population(model, set, drill), member, drill),
			total: true,
		});
		const total = broken?.find((r) => r.some((c) => text(c) === '{"mark":"all"}'));
		const at = line === "m2" ? 2 : 3;
		expect(num(total?.[at]), `${line} breakdown of ${text(row)}`).toBe(valueAt(tile, row, line));
	}
	return true;
}

describe("a drill lists exactly the rows its mark counts", () => {
	it("for every group, Other, total and time point of a generated answer", () => {
		const seen = { rows: 0, other: 0 };
		fc.assert(
			fc.property(fc.array(rowArb, { maxLength: 14 }), queryArb, (drawn, tile) => {
				const data = dataOf(drawn);
				const rows = answer(data, tile);
				if (rows === undefined) return;
				for (const row of rows) {
					if (!checkRow(data, tile, row)) continue;
					seen.rows += 1;
					if (row.some((c) => text(c) === '{"mark":"other"}')) seen.other += 1;
				}
			}),
			{ numRuns: 250 },
		);
		// The law reached real answers, Other rows among them.
		expect(seen.rows).toBeGreaterThan(500);
		expect(seen.other).toBeGreaterThan(20);
	});
});
