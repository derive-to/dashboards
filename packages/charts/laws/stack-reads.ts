import { keyOf, pairKey, type Scene } from "../src/index";
import { LEAST_BAR } from "./row-bars";
import { of, pastWords, stopsOf } from "./scene";
import { type Datum, LEAST, offScale, PARTING, type Placed } from "./scene-data";
import { barsFromZero, type Painted } from "./scene-reads";
import { type Given, standing, valueAt } from "./stack-cases";

// Readers of a stack, for its laws. What each mark owes is worked out from the data given:
// which parts are drawn apart and which fold into Other, each row's value for each, its share.
// The only things read off the picture are which parts it left out (`scene.left`, which a law of
// its own holds to the rule), Other's key when the host gave no Other, and which rows it drew.

/** A part as drawn, as owed: its key, and the places of the parts given it stands for. */
export type Owed = { key: string; parts: readonly number[]; other: boolean };

/** Whether a part is Other, as a host says it: by its flag or its name. */
const otherGiven = (part: { label: string; other?: boolean }) =>
	part.other === true || part.label.trim().toLowerCase() === "other";

/** The keys a scene names as left out. */
const leftKeys = (scene: Scene) => new Set((scene.left ?? []).map((left) => left.key));

/** The legend's swatches, in order. */
const swatches = (scene: Scene) => of(scene, "legend", "rect");

/**
 * The parts drawn, in their order, as owed: each part that is no Other and is not left out, in
 * the order given; then, when there is a host's Other or a part folded, Other, keyed by the
 * host's first Other or else (a key no part has) by the legend's last swatch. A measure that does
 * not add up folds nothing: its Others are parts like any other, drawn last.
 */
export function owedColumns(scene: Scene, given: Given): Owed[] {
	const left = leftKeys(scene);
	const parts = given.data.parts.map((part, i) => ({ part, i }));
	const own = parts.filter(({ part }) => !otherGiven(part));
	const others = parts.filter(({ part }) => otherGiven(part));
	const plain = (list: typeof parts) =>
		list
			.filter(({ part }) => !left.has(keyOf(part)))
			.map(({ part, i }) => ({ key: keyOf(part), parts: [i], other: false }));
	if (given.measure.additive === false)
		return [...plain(own), ...plain(others).map((o) => ({ ...o, other: true }))];
	const folded = own.filter(({ part }) => left.has(keyOf(part)));
	const into = [...others, ...folded].map(({ i }) => i).toSorted((a, b) => a - b);
	const [host] = others;
	const key = host === undefined ? (swatches(scene).at(-1)?.key ?? "") : keyOf(host.part);
	return [...plain(own), ...(into.length === 0 ? [] : [{ key, parts: into, other: true }])];
}

/** A row's value for a part drawn: its own, or for Other its parts' values added up (in a stack, those of zero or more). */
function owedValue(given: Given, row: number, column: Owed): number | null {
	const values = column.parts.map((p) => valueAt(given, row, p));
	if (column.parts.length === 1) return values[0] ?? null;
	const stacks = standing(given) !== "grouped";
	const kept = values.filter((v): v is number => v !== null && (v >= 0 || !stacks));
	return kept.length === 0 ? null : kept.reduce((sum, v) => sum + v, 0);
}

/**
 * Whether a stack writes shares: a measure that adds up with a value above zero in some part
 * drawn, Other's being its parts added up.
 */
export function sharesWritten(scene: Scene, given: Given): boolean {
	if (given.measure.additive === false) return false;
	const columns = owedColumns(scene, given);
	return given.data.rows.some((_row, i) =>
		columns.some((column) => (owedValue(given, i, column) ?? 0) > 0),
	);
}

/** The rows drawn: each stop's key with the row given it names. Rows are keyed apart. */
export function drawnRows(scene: Scene, given: Given) {
	const rows = given.data.rows.map((row, i) => ({ key: keyOf(row), i }));
	return stopsOf(scene).flatMap((stop) => rows.filter((row) => row.key === stop.key));
}

/** A row's segments, left to right, each with its part's place among the parts drawn. */
function segmentsIn(scene: Scene, rowKey: string, columns: readonly Owed[]) {
	const bars = of(scene, "bar", "rect");
	return columns
		.flatMap((column, at) =>
			bars.filter((b) => b.key === pairKey(column.key, rowKey)).map((bar) => ({ bar, at })),
		)
		.toSorted((a, b) => a.bar.x - b.bar.x);
}

/** A drawn row's segments and the values they owe: its share of the row's values above zero, as shares. */
function rowScaled(
	scene: Scene,
	row: { key: string; i: number },
	at: { given: Given; shares: boolean },
) {
	const columns = owedColumns(scene, at.given);
	const values = columns.map((c) => owedValue(at.given, row.i, c));
	const whole = at.shares
		? values.reduce<number>((sum, v) => sum + (v !== null && v > 0 ? v : 0), 0)
		: 1;
	const data: Datum[] = values.flatMap((value, c) =>
		value !== null && value > 0
			? [{ key: pairKey(columns[c]?.key ?? "", row.key), value: value / whole }]
			: [],
	);
	const marks: Placed[] = segmentsIn(scene, row.key, columns).map(({ bar }) => ({
		key: bar.key,
		at: bar.width,
	}));
	return { marks, data };
}

/**
 * Every stacked segment off its value: each segment's own length, the partings between them
 * aside, is in proportion to its value, so a part reads the same in any row and beside any
 * other; a segment at its least only stands for a small value. Stacked, on one scale from zero
 * shared by every row. As shares, each row's segments are in proportion to their shares of its
 * values above zero, its partings taken out of the whole width first, as a parts bar's are.
 */
export function stackedOff(scene: Scene, given: Given, shares: boolean): string[] {
	const rows = drawnRows(scene, given).map((row) => rowScaled(scene, row, { given, shares }));
	const rule = { zero: 0, least: LEAST };
	if (shares) return rows.flatMap(({ marks, data }) => offScale(marks, data, rule));
	return offScale(
		rows.flatMap((row) => row.marks),
		rows.flatMap((row) => row.data),
		rule,
	);
}

/** Every row of shares whose bar does not run the plot's whole width, by its key. */
export function shortShares(scene: Scene, given: Given): string[] {
	const columns = owedColumns(scene, given);
	const { plot } = scene;
	const slack = 1e-6 * Math.max(1, plot.width);
	return drawnRows(scene, given).flatMap((row) => {
		const segments = segmentsIn(scene, row.key, columns).map((s) => s.bar);
		const first = segments[0];
		const last = segments.at(-1);
		if (first === undefined || last === undefined) return [];
		const starts = Math.abs(first.x - plot.x) <= slack;
		const ends = Math.abs(last.x + last.width - (plot.x + plot.width)) <= slack;
		return starts && ends
			? []
			: [`${row.key} runs ${String(first.x)} to ${String(last.x + last.width)}`];
	});
}

/** Every bar side by side off its value: each read whole from the zero line, its length its value's on one scale. */
export function groupedOff(scene: Scene, given: Given): string[] {
	const zero = of(scene, "zero", "line")[0]?.x1;
	const bars = of(scene, "bar", "rect");
	if (zero === undefined) return bars.length === 0 ? [] : ["no zero line"];
	const read = barsFromZero(bars, { zero, least: LEAST_BAR });
	const columns = owedColumns(scene, given);
	const data = drawnRows(scene, given).flatMap((row) =>
		columns.flatMap((column) => {
			const value = owedValue(given, row.i, column);
			return value === null ? [] : [{ key: pairKey(column.key, row.key), value }];
		}),
	);
	return [...read.adrift, ...offScale(read.marks, data, { zero: 0, least: LEAST_BAR })];
}

/**
 * Every row whose marks break the parts' order or overlap: in a stack each segment starts after
 * the one before it ends, by no more than a parting, in the parts' order; side by side each
 * part's bar is under the one before it.
 */
export function outOfOrder(scene: Scene, given: Given): string[] {
	const columns = owedColumns(scene, given);
	const grouped = standing(given) === "grouped";
	const slack = 1e-6 * Math.max(1, scene.plot.width);
	return drawnRows(scene, given).flatMap((row) => {
		const segments = segmentsIn(scene, row.key, columns);
		const sorted = grouped ? segments.toSorted((a, b) => a.bar.y - b.bar.y) : segments;
		return sorted.slice(1).flatMap((now, n) => {
			const before = sorted[n];
			if (before === undefined) return [];
			const gap = grouped
				? now.bar.y - (before.bar.y + before.bar.height)
				: now.bar.x - (before.bar.x + before.bar.width);
			const kept = now.at > before.at && gap >= -slack && (grouped || gap <= PARTING + slack);
			return kept
				? []
				: [`${row.key}: part ${String(now.at)} after ${String(before.at)}, ${String(gap)} apart`];
		});
	});
}

/** The parts drawn as the laws' palette rule reads them: each with every mark of it, in every row. */
export function paintedOf(scene: Scene, given: Given): Painted[] {
	const rows = drawnRows(scene, given);
	return owedColumns(scene, given).map((column) => {
		// Other wears its host's first Other's colour when it brings one, as a parts chart's does.
		const part = given.data.parts.find((p) => keyOf(p) === column.key);
		const keys = [column.key, ...rows.map((row) => pairKey(column.key, row.key))];
		return {
			keys,
			other: column.other,
			slot: column.other ? undefined : part?.slot,
			color: part?.color,
		};
	});
}

/**
 * Every part or row given that the chart neither draws nor names as left out: a row is a stop or
 * left out; a part is drawn, named in the legend or counted by it, folded, or left out.
 */
export function unaccounted(scene: Scene, given: Given): string[] {
	if (pastWords(scene).length === 0) return [];
	const left = leftKeys(scene);
	const stops = new Set(stopsOf(scene).map((s) => s.key));
	const rows = given.data.rows
		.map((r) => keyOf(r))
		.filter((key) => !stops.has(key) && !left.has(key));
	const columns = owedColumns(scene, given);
	const named = swatches(scene).map((s) => s.key);
	const counted = of(scene, "more", "text").some((t) => t.y < scene.plot.y);
	const legend =
		named.every((key, i) => key === columns[i]?.key) &&
		(counted ? named.length < columns.length : named.length === columns.length);
	return [
		...rows,
		...(legend ? [] : [`legend ${named.join()} for ${columns.map((c) => c.key).join()}`]),
	];
}

/** Two keys in a fixed order that does not hang on the reader's locale. */
const keyOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The rows' keys in the order owed: as given, or by what their values above zero add up to,
 * largest first, ties by key; Other last.
 */
export function rowsOwed(scene: Scene, given: Given): string[] {
	const columns = owedColumns(scene, given);
	const rows = given.data.rows.map((row, i) => {
		const values = columns.flatMap((c) => owedValue(given, i, c) ?? []);
		const adds = given.measure.additive !== false;
		const size = adds
			? values.filter((v) => v > 0).reduce((s, v) => s + v, 0)
			: Math.max(...values);
		const valued = adds ? values.some((v) => v > 0) : values.length > 0;
		return { key: keyOf(row), other: row.other === true, size: valued ? size : null };
	});
	const byValue = given.sort === "value";
	const group = (r: (typeof rows)[number]) => (r.other ? 2 : byValue && r.size === null ? 1 : 0);
	return rows
		.map((r, i) => ({ r, i }))
		.toSorted(
			(a, b) =>
				group(a.r) - group(b.r) ||
				(byValue ? (b.r.size ?? 0) - (a.r.size ?? 0) || keyOrder(a.r.key, b.r.key) : 0) ||
				a.i - b.i,
		)
		.map(({ r }) => r.key);
}
