import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	breakdownQuery,
	composeDrill,
	countQuery,
	type Drawn,
	distinctQuery,
	drillModel,
	keptPath,
	population,
	rowSelection,
} from "../src/engine/index";
import {
	type Drill,
	defineModel,
	markedRows,
	type Principal,
	type ResultRows,
	resolveRange,
	resultColumns,
	type Selection,
	type WireQuery,
} from "../src/index";
import { type DataRow, evaluate, OracleError } from "../src/oracle/index";

/**
 * Each kind of number lists the rows behind it (Rules, section 2), checked against the oracle
 * for generated rows: an average, min, max and percentile list the rows with a value, whether or
 * not their field may be shown; a line's own filter narrows its rows; a distinct count lists
 * its values, never "not set"; a ratio's flag on a field that compares without case marks the
 * rows its numerator counts; the period before lists its own rows; the time windows hold in a
 * zone with a daylight-saving change; a searched Breakdown's Other is the searched rows left
 * out; and a path never fixes one field twice.
 */

const model = drillModel(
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

const principal: Principal = { channel: "user", viewer: { id: "u1" } };
const NOW = new Date(Date.UTC(2026, 10, 11));
const ZONES = ["UTC", "America/New_York"] as const;

const rowArb = fc.record({
	s: fc.constantFrom("ab", "abc", "b", "bc", "c", null),
	c: fc.constantFrom("x", "X", "y", null),
	n: fc.constantFrom(1, 2, 7, null),
	h: fc.constantFrom(3, null),
	who: fc.constantFrom("u1", "u2", null),
	day: fc.integer({ min: 1, max: 9 }),
	hour: fc.integer({ min: 0, max: 23 }),
});

type Drawn1 = typeof rowArb extends fc.Arbitrary<infer R> ? R : never;

const dataOf = (drawn: readonly Drawn1[]) => ({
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

const calendarOf = (zone: string) => ({
	timezone: zone,
	weekStart: 1 as const,
	fiscalYearStartMonth: 1,
});

function answer(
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

const num = (cell: unknown) =>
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
const COUNTED: Readonly<Record<string, string>> = Object.freeze({
	m1: "m1",
	m2: "m6",
	m3: "m6",
	m4: "m6",
	m5: "m6",
	m7: "m8",
	m10: "m10",
	m12: "m12",
});

const tileArb = fc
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

function drawnOf(
	tile: WireQuery,
	rows: ResultRows,
	zone: string,
	range?: { from: string; to: string },
): Drawn {
	const span = range === undefined ? undefined : resolveRange(range, 0, calendarOf(zone));
	return {
		columns: resultColumns(model, tile),
		rows,
		calendar: calendarOf(zone),
		...(span === undefined ? {} : { span }),
	};
}

function setOf(
	tile: WireQuery,
	steps: Selection["steps"],
	measure: string,
	zone: string,
	range?: { from: string; to: string },
) {
	const drill: Drill = { steps, measure };
	const at = range === undefined ? tile : { ...tile, time: { dimension: "item.at", range } };
	const clock = { now: NOW, calendar: calendarOf(zone), quantumSeconds: 60 };
	return { drill, set: composeDrill({ model, query: at, drill, readable: () => true, clock }) };
}

/** Every line's item count is the value of the line that counts its rows, for a row of an answer. */
function checkLines(
	data: ReturnType<typeof dataOf>,
	tile: WireQuery,
	row: ResultRows[number],
	ctx: { zone: string; range?: { from: string; to: string } },
) {
	const columns = resultColumns(model, tile);
	const at = (id: string) => num(row[columns.findIndex((c) => c.id === id)]);
	const rows =
		answer(
			data,
			ctx.range === undefined
				? tile
				: { ...tile, time: { dimension: "item.at", range: ctx.range } },
			ctx.zone,
		) ?? [];
	const picked = rowSelection(
		drawnOf(tile, rows, ctx.zone, ctx.range ?? (tile.time?.range as { from: string; to: string })),
		row,
	);
	if ("refused" in picked) return;
	for (const [line, counts] of Object.entries(COUNTED)) {
		const { drill, set } = setOf(tile, picked.selection.steps, line, ctx.zone, ctx.range);
		const items = num(answer(data, countQuery(population(model, set, drill)), ctx.zone)?.[0]?.[0]);
		expect(items, `${line} of ${JSON.stringify(row)} in ${ctx.zone}`).toBe(at(counts));
	}
	const distinct = setOf(tile, picked.selection.steps, "m9", ctx.zone, ctx.range);
	const values =
		answer(
			data,
			distinctQuery(population(model, distinct.set, distinct.drill), "item.who", {
				skip: 0,
				take: 50,
			}),
			ctx.zone,
		) ?? [];
	expect(
		values.some((v) => v[0] === null),
		"a distinct list never lists not set",
	).toBe(false);
	expect(values.length, `distinct of ${JSON.stringify(row)}`).toBe(at("m9"));
	const ratio = setOf(tile, picked.selection.steps, "m11", ctx.zone, ctx.range);
	const only = num(
		answer(data, countQuery(population(model, ratio.set, ratio.drill, true)), ctx.zone)?.[0]?.[0],
	);
	const base = population(model, ratio.set, ratio.drill);
	const flagged = { member: "item.dd_flag_rate", op: "equals" as const, values: [true] };
	const filters = base.filters === undefined ? flagged : { all: [base.filters, flagged] };
	expect(
		num(answer(data, countQuery({ ...base, filters }), ctx.zone)?.[0]?.[0]),
		"flag on a ci field",
	).toBe(only);
}

describe("each kind of number lists the rows behind it", () => {
	it("for averages, percentiles, a line's own filter, distinct counts, a ci flag, the period before, and a DST zone", () => {
		let seen = 0;
		fc.assert(
			fc.property(fc.array(rowArb, { maxLength: 16 }), tileArb, (drawn, { tile, zone }) => {
				const data = dataOf(drawn);
				const evaluated = (() => {
					try {
						return evaluate({
							model,
							data,
							query: tile,
							principal,
							now: NOW,
							calendar: calendarOf(zone),
						});
					} catch (error) {
						if (error instanceof OracleError) throw new Error(error.message);
						throw error;
					}
				})();
				if (evaluated === undefined) return;
				for (const row of markedRows(tile, evaluated)) {
					checkLines(data, tile, row, { zone });
					seen += 1;
				}
				const previous = evaluated.compare;
				if (previous === undefined) return;
				const before = {
					...tile,
					time: {
						dimension: "item.at",
						range: previous.range,
						...(tile.time?.grain === undefined ? {} : { grain: tile.time.grain }),
					},
				};
				for (const row of markedRows(before, { rows: previous.rows }))
					checkLines(data, before, row, { zone, range: previous.range });
			}),
			{ numRuns: 150 },
		);
		expect(seen).toBeGreaterThan(200);
	});
});

describe("a searched Breakdown's Other", () => {
	it("lists the rows that match the search and are in none of the groups kept", () => {
		fc.assert(
			fc.property(
				fc.array(rowArb, { minLength: 4, maxLength: 20 }),
				fc.constantFrom("b", "a", "c"),
				(drawn, text) => {
					const data = dataOf(drawn);
					const tile: WireQuery = {
						kind: "aggregate",
						source: "item",
						measures: [{ id: "m1", measure: "item.count" }],
					};
					const drill: Drill = { steps: [] };
					const query = {
						...breakdownQuery(population(model, tile, drill), "item.s", drill, { search: text }),
						limit: 1,
					};
					const rows = answer(data, query, "UTC") ?? [];
					const other = rows.find((r) => JSON.stringify(r[0]) === '{"mark":"other"}');
					if (other === undefined) return;
					const picked = rowSelection(
						{ ...drawnOf(query, rows, "UTC"), limited: true, search: { member: "item.s", text } },
						other,
					);
					if ("refused" in picked) throw new Error(picked.refused);
					const { set } = setOf(tile, picked.selection.steps, "m1", "UTC");
					expect(num(answer(data, countQuery(set), "UTC")?.[0]?.[0])).toBe(num(other[1]));
				},
			),
			{ numRuns: 200 },
		);
	});
});

describe("a path", () => {
	const field = fc.constantFrom("item.s", "item.c", "item.at");
	const step = fc.record({ member: field, other: fc.boolean() }).map(
		(r): Selection => ({
			steps: [
				r.member === "item.at"
					? { bucket: { member: r.member, from: "2026-11-02", to: "2026-11-03" } }
					: r.other
						? { other: { members: [r.member], kept: [["x"]] } }
						: { group: [{ member: r.member, value: "x" }] },
			],
		}),
	);

	it("never fixes one field twice, and always keeps its last step", () => {
		fc.assert(
			fc.property(fc.array(step, { minLength: 1, maxLength: 8 }), (path) => {
				const kept = keptPath(path);
				expect(kept.at(-1)).toBe(path.length - 1);
				const fixed = kept.flatMap((i) =>
					(path[i]?.steps ?? []).flatMap((s) =>
						"group" in s ? s.group.map((g) => g.member) : "bucket" in s ? [s.bucket.member] : [],
					),
				);
				expect(new Set(fixed).size).toBe(fixed.length);
			}),
		);
	});
});
