import { answerInvalid, EngineError } from "../error/refusal";
import { decimalNumber } from "../exact/aligned";
import { cellDigits } from "../exact/text";
import type { Model } from "../model/types";
import type { Calendar, Cell, Grain, WireQuery } from "../query/types";
import { type CalcRefs, valueRow } from "../result/calc";
import { comparator, compareKeys, type Group, type Key } from "../result/order";
import { zeroValues } from "../result/zero";
import { bucketLabels, epochDayLabel } from "../time/bucket";
import { formatTextTime, wholeMicros } from "../time/instant";
import type { Span } from "../time/range";
import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";
import type { KeyCol } from "./statement";

/** A value from the driver as a plain primitive; big integers arrive as text. */
export function primitive(raw: unknown, column: string): Primitive {
	if (raw === null || raw === undefined) return null;
	if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") return raw;
	if (typeof raw === "bigint") return raw.toString();
	throw answerInvalid(
		column,
		`the driver returned a ${typeof raw} where a plain value was expected.`,
	);
}

export function dimensionKey(value: unknown, index: number, key: KeyCol | undefined): Primitive {
	const cell = primitive(value, `dimension ${index + 1}`);
	if (key?.type !== "decimal" || cell === null) return cell;
	const digits = cellDigits(cell);
	const result = digits === undefined ? undefined : decimalNumber(digits);
	if (result === undefined)
		throw new EngineError(
			"QUERY_INVALID",
			"A decimal group cannot be represented exactly. Filter the rows or view records.",
		);
	return result;
}

/** How a row of a level is laid out: [bucket][keys][labels of ci keys][measure columns]. */
export type Layout = {
	grain?: Grain;
	bucket: boolean;
	keys: readonly KeyCol[];
	measures: readonly { width: number; decode: (raw: readonly unknown[]) => Cell }[];
};

/** A row of a level: its bucket, key and labels, its measure cells, and the columns they came from. */
export type Decoded = {
	bucket: Primitive;
	key: Key;
	shown: Primitive[];
	cells: Cell[];
	raw: readonly unknown[];
};

function bucketLabel(raw: unknown, grain: Grain | undefined): Primitive {
	if (raw === null || raw === undefined || grain === undefined) return null;
	return grain === "hour"
		? formatTextTime(wholeMicros(raw, "bucket"))
		: epochDayLabel(Number(primitive(raw, "bucket")));
}

export function decodeRow(layout: Layout, raw: readonly unknown[]): Decoded {
	let rest = raw;
	const next = (n: number) => {
		const part = rest.slice(0, n);
		rest = rest.slice(n);
		return part;
	};
	const bucket = layout.bucket ? bucketLabel(next(1)[0], layout.grain) : null;
	const key = next(layout.keys.length).map((v, i) => dimensionKey(v, i, layout.keys[i]));
	const labels = next(layout.keys.filter((k) => k.label !== undefined).length).map((v, i) =>
		primitive(v, `label ${i + 1}`),
	);
	const shown = key.map((k, i) =>
		layout.keys[i]?.label === undefined ? k : (labels.shift() ?? null),
	);
	return { bucket, key, shown, cells: decodeCells(layout.measures, rest), raw: rest };
}

/** The measure cells of a row's measure columns. */
export function decodeCells(measures: Layout["measures"], raw: readonly unknown[]): Cell[] {
	return measures.reduce<{ at: number; cells: Cell[] }>(
		(done, m) => ({
			at: done.at + m.width,
			cells: [...done.cells, m.decode(raw.slice(done.at, done.at + m.width))],
		}),
		{ at: 0, cells: [] },
	).cells;
}

/** Measures, then calcs from them, in the query's column order. */
export function withCalcs(query: WireQuery, cells: readonly Cell[], refs: CalcRefs = {}): Cell[] {
	return valueRow(query, cells, refs);
}

/** Groups ranked by the query's order, ties by key: the oracle's rule, from its one owner. */
export function rank<G extends Group<Cell[]>>(query: WireQuery, groups: readonly G[]): G[] {
	const byOrder = comparator(query, 0);
	return groups.toSorted((a, b) => byOrder(a, b) || compareKeys(a.key, b.key));
}

/** Rows split by bucket: bucket order, then the query's order within it, then the key. */
export function sortSplit<G extends Group<Cell[]>>(query: WireQuery, groups: readonly G[]): G[] {
	const byTime = comparator(query, 1);
	return groups.toSorted(
		(a, b) =>
			compareKeys(a.key.slice(0, 1), b.key.slice(0, 1)) ||
			byTime(a, b) ||
			compareKeys(a.key, b.key),
	);
}

export type FillCtx = {
	model: Model;
	query: WireQuery;
	span: Span | undefined;
	calendar: Calendar;
};

/** With `fill: "zero"`, every bucket of the range for every kept group, in bucket then rank order. */
export function fill(
	ctx: FillCtx,
	groups: readonly Group<Cell[]>[],
	ranked: readonly Key[],
): Group<Cell[]>[] {
	const grain = ctx.query.time?.grain;
	if (ctx.query.fill !== "zero" || grain === undefined || ctx.span === undefined)
		return [...groups];
	const byId = new Map(groups.map((g) => [canonical(g.key), g]));
	const zero = zeroValues(ctx.model, ctx.query);
	return bucketLabels(ctx.span, grain, ctx.calendar).flatMap((label) =>
		ranked.map((dims) => {
			const key: Key = [label, ...dims];
			return byId.get(canonical(key)) ?? { key, value: zero };
		}),
	);
}

/**
 * Per-bucket rows of Other or totals, sorted by bucket; without a grain, one row. `refsOf`
 * gives each bucket's reference rows for formulas that read them.
 */
export function perBucketRows(
	query: WireQuery,
	rows: readonly Decoded[],
	refsOf: (bucket: Primitive) => CalcRefs = () => ({}),
): Cell[][] {
	const grain = query.time?.grain !== undefined;
	return rows
		.map((r) => ({ key: [r.bucket], value: withCalcs(query, r.cells, refsOf(r.bucket)) }))
		.toSorted((a, b) => compareKeys(a.key, b.key))
		.map((g) => [...(grain ? g.key : []), ...g.value]);
}

/** What each group shows: its ci labels where it has them, else its key. */
export function labelling(groups: readonly Decoded[]): (key: Key) => Cell[] {
	const labels = new Map(groups.map((g) => [canonical(g.key), g.shown]));
	return (key) => [...(labels.get(canonical(key)) ?? key)];
}
