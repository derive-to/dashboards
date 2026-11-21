import { expect } from "vitest";
import {
	type Drill,
	formatTextTime,
	type ResultRows,
	resultColumns,
	type Selection,
	type WireQuery,
} from "../src/index";
import {
	composeDrill,
	countQuery,
	type Drawn,
	distinctQuery,
	population,
	rowSelection,
} from "../src/query/drill/internal";
import { resolveRange } from "../src/time/range";

/**
 * Each kind of number lists the rows behind it (Rules, section 2), checked against the oracle
 * for generated rows: an average, min, max and percentile list the rows with a value, whether or
 * not their field may be shown; a line's own filter narrows its rows; a distinct count lists
 * its values, never "not set"; a ratio's flag on a field that compares without case marks the
 * rows its numerator counts; the period before lists its own rows; the time windows hold in a
 * zone with a daylight-saving change; a searched Breakdown's Other is the searched rows left
 * out; and a path never fixes one field twice.
 */

import { answer, COUNTED, calendarOf, type dataOf, model, NOW, num } from "./drill-semantics-arbs";
export function drawnOf(
	tile: WireQuery,
	rows: ResultRows,
	zone: string,
	range?: { from: string; to: string },
): Drawn {
	const span = range === undefined ? undefined : resolveRange(range, 0n, calendarOf(zone));
	return {
		columns: resultColumns(model, tile),
		rows,
		calendar: calendarOf(zone),
		...(span === undefined
			? {}
			: { range: { from: formatTextTime(span.from), to: formatTextTime(span.to) } }),
	};
}

export function setOf(
	tile: WireQuery,
	steps: Selection["steps"],
	measure: string,
	place: { zone: string; range?: { from: string; to: string } },
) {
	const { zone, range } = place;
	const drill: Drill = { steps, measure };
	const at = range === undefined ? tile : { ...tile, time: { dimension: "item.at", range } };
	const clock = { now: NOW, calendar: calendarOf(zone), quantumSeconds: 60 };
	return { drill, set: composeDrill({ model, query: at, drill, readable: () => true, clock }) };
}

/** Every line's item count is the value of the line that counts its rows, for a row of an answer. */
export function checkLines(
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
	const lines = { tile, steps: picked.selection.steps, ctx, row, at };
	checkCounted(data, lines);
	checkDistinct(data, lines);
	checkFlag(data, lines);
}

type Lines = {
	tile: WireQuery;
	steps: Selection["steps"];
	ctx: { zone: string; range?: { from: string; to: string } };
	row: ResultRows[number];
	at: (id: string) => number | undefined;
};

/** Each counted line's item count is the value of the line that counts its rows. */
function checkCounted(data: ReturnType<typeof dataOf>, l: Lines) {
	const { tile, ctx, row, at } = l;
	for (const [line, counts] of Object.entries(COUNTED)) {
		const { drill, set } = setOf(tile, l.steps, line, ctx);
		const items = num(answer(data, countQuery(population(model, set, drill)), ctx.zone)?.[0]?.[0]);
		expect(items, `${line} of ${JSON.stringify(row)} in ${ctx.zone}`).toBe(at(counts));
	}
}

/** A distinct count lists its values, never "not set", as many as it counts. */
function checkDistinct(data: ReturnType<typeof dataOf>, l: Lines) {
	const { tile, ctx, row, at } = l;
	const distinct = setOf(tile, l.steps, "m9", ctx);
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
}

/** A ratio's numerator flag marks exactly the rows its Only filter lists, on a ci field too. */
function checkFlag(data: ReturnType<typeof dataOf>, l: Lines) {
	const { tile, ctx } = l;
	const ratio = setOf(tile, l.steps, "m11", ctx);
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
