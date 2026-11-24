// Whether marks are drawn for their data: each mark paired with the datum it stands for, by the
// key both carry, and every pair on one scale. A larger value never sits lower or shorter, and
// equal steps in value are equal steps in pixels. Worked out from the marks and the data alone,
// never with the chart's own scale, so a mark drawn at the wrong place or length for its value
// is found whatever the code meant; and the numbers on the axis, when given, held to that scale.

import { type Axis, axisOff } from "./scene-ticks";

export { offPaths, PATH_SLACK, runsOf, strays, verticesAt } from "./scene-paths";

/**
 * The least height a column, a segment or a bin is drawn at, and the least side of a cell: half
 * a pixel, the library's rule for a mark that stands beside others of its kind, stated here once
 * for every law (a bar lying down has its own, a whole pixel: `LEAST_BAR` in `row-bars.ts`).
 */
export const LEAST = 0.5;

/**
 * The house's other numbers a law judges a picture by, stated here apart from `src`, so a wrong
 * number in the theme fails a law and does not move it: the hair of surface between two marks
 * that touch, the wider parting between the fills one whole is cut into (a treemap's cells, a
 * parts bar's segments), the gap between a mark and the number beside it, and the least gap
 * between two numbers on an axis.
 */
export const HAIR = 1;
export const PARTING = 2;
export const GAP = { value: 7, ticks: 12 };

/** A mark as a law reads it: whose it is, and where it sits along its value's scale (larger for a larger value). */
export type Placed = { key: string | undefined; at: number };

/** A datum a mark must stand for: whose it is, and its value. */
export type Datum = { key: string; value: number };

/** What else is known of the scale: where zero sits, and the least a mark is drawn at. */
export type ScaleRule = {
	/** Where a value of zero sits, when the scale passes through it (a length from zero). */
	zero?: number;
	/** A heat scale can resolve adjacent subnormal values without an axis. */
	preserveSubnormals?: boolean;
	/**
	 * The least distance from `zero` a mark is drawn at, however small its value. A mark that
	 * near zero need only stand for a value no further from it.
	 */
	least?: number;
	/** How far a place may be off and be the same: more than float error for places read off a path, whose numbers are written to a thousandth. */
	slack?: number;
	/**
	 * How far apart in value the whole scale reaches: the data it was made for, drawn or not.
	 * Values far closer together than that may sit at one place, a float apart. The values
	 * paired, when left out.
	 */
	span?: number;
	/** The value axis the marks are drawn against: each number written on it must sit where the marks' scale puts it. */
	axis?: Axis;
};

type Pair = { key: string; value: number; at: number };

/** Some things in groups by their key. */
function byKey<T extends { key: string | undefined }>(list: readonly T[]): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of list)
		if (item.key !== undefined) groups.set(item.key, [...(groups.get(item.key) ?? []), item]);
	return groups;
}

/** The least number a float holds with all its digits: below it, a value is zero within float slack. */
const NORMAL = 2 ** -1022;

/** A value as a scale can place it: one too small for its digits is zero. */
const placeable = (value: number) => (Math.abs(value) < NORMAL ? 0 : value);

/**
 * Each mark with its datum, by key. Things of one key are told apart only by their values, so
 * they pair smallest with smallest. A mark with no datum, a datum with no mark, and a mark with
 * no key are each a failure.
 */
function paired(marks: readonly Placed[], data: readonly Datum[], rule: ScaleRule) {
	const drawn = byKey(marks);
	const given = byKey(data);
	const keyless = marks.filter((mark) => mark.key === undefined).map(() => "a mark with no key");
	const keys = [...new Set([...drawn.keys(), ...given.keys()])];
	const failures = [...keyless];
	const pairs = keys.flatMap((key): Pair[] => {
		const ats = (drawn.get(key) ?? []).map((m) => m.at).toSorted((a, b) => a - b);
		const values = (given.get(key) ?? [])
			.map((d) => (rule.preserveSubnormals === true ? d.value : placeable(d.value)))
			.toSorted((a, b) => a - b);
		if (ats.length !== values.length)
			failures.push(`${key}: ${String(ats.length)} marks for ${String(values.length)} values`);
		return values.flatMap((value, i) => {
			const at = ats[i];
			return at === undefined ? [] : [{ key, value, at }];
		});
	});
	return { pairs, failures };
}

/** How far a place may be off and still be the same place: float error, at any size. */
const slackOf = (pairs: readonly Pair[], rule: ScaleRule) =>
	(rule.slack ?? 1e-6) +
	1e-9 * Math.max(Math.abs(rule.zero ?? 0), ...pairs.map((p) => Math.abs(p.at)));

/** Whether a mark sits at its least, so near zero that its place says only that its value is small. */
const atLeast = (pair: Pair, rule: ScaleRule, slack: number) =>
	rule.least !== undefined && Math.abs(pair.at - (rule.zero ?? 0)) <= rule.least + slack;

/** Every pair whose larger value sits lower than a smaller one. */
function outOfOrder(pairs: readonly Pair[], slack: number): string[] {
	const sorted = pairs.toSorted((a, b) => a.value - b.value || a.at - b.at);
	return sorted.slice(1).flatMap((pair, i) => {
		const before = sorted[i];
		if (before === undefined || pair.value === before.value || pair.at >= before.at - slack)
			return [];
		return [
			`${pair.key} (${String(pair.value)}) sits below ${before.key} (${String(before.value)})`,
		];
	});
}

/**
 * The scale the pairs are drawn on, from the two furthest apart in value (with zero, when the
 * scale passes through it): where a value sits on it, and the value at a place. Nothing when
 * every value is one.
 */
function scaleOf(pairs: readonly Pair[], rule: ScaleRule) {
	const anchors = [
		...pairs,
		...(rule.zero === undefined ? [] : [{ key: "zero", value: 0, at: rule.zero }]),
	];
	const sorted = anchors.toSorted((a, b) => a.value - b.value);
	const [low] = sorted;
	const high = sorted.at(-1);
	if (low === undefined || high === undefined || high.value === low.value) return;
	const width = high.value - low.value;
	const rise = high.at - low.at;
	// A share of the way along, never pixels per unit of value: values a float's least apart
	// would make that more than a float holds.
	return {
		rise,
		width,
		place: (value: number) => low.at + ((value - low.value) / width) * rise,
		fitted: {
			from: low.at,
			to: high.at,
			value: (at: number) => low.value + ((at - low.at) / rise) * width,
		},
	};
}

/**
 * Whether values that differ sit at one place: the scale does not rise, though the values are
 * further apart than a float's breadth of the span it was made for. Places read coarsely (off
 * a path) that all lie within that coarseness of one another cannot show which value is the
 * larger, and are not said to.
 */
function flatOf(
	free: readonly Pair[],
	scale: ReturnType<typeof scaleOf>,
	rule: ScaleRule,
): string[] {
	if (scale === undefined || scale.rise > 0) return [];
	const ats = free.map((pair) => pair.at);
	const blurred = rule.slack !== undefined && Math.max(...ats) - Math.min(...ats) <= rule.slack;
	const told = scale.width > 1e-9 * (rule.span ?? scale.width);
	return told && !blurred ? ["values that differ sit at one place"] : [];
}

/**
 * Every way some marks break "order follows value on one scale": a mark that cannot be paired
 * with its datum by key; a larger value sitting lower or shorter; values that differ all at one
 * place; and a mark off the straight line through the rest (equal steps in value, equal steps
 * in pixels), within float slack; and a number on the axis given (`rule.axis`) not where that
 * scale puts its value. Each mark's `at` grows with its value: a length from zero, a
 * height up from the zero line, an opacity, a place across. An empty list is a sound picture.
 */
export function offScale(
	marks: readonly Placed[],
	data: readonly Datum[],
	rule: ScaleRule = {},
): string[] {
	const { pairs, failures } = paired(marks, data, rule);
	const slack = slackOf(pairs, rule);
	const free = pairs.filter((pair) => !atLeast(pair, rule, slack));
	const scale = scaleOf(free, rule);
	const flat = flatOf(free, scale, rule);
	// With every value one, every mark sits at one place: zero's, when that is the value.
	const one = rule.zero !== undefined && free[0]?.value === 0 ? rule.zero : (free[0]?.at ?? 0);
	const off = (pair: Pair) => {
		const expected = scale === undefined ? one : scale.place(pair.value);
		const there = Math.abs(pair.at - expected) <= slack;
		// A mark at its least is right when its value is no further from zero, or when it sits
		// where its value does (a value right at the least, a float either side of it).
		if (atLeast(pair, rule, slack))
			return !there && Math.abs(expected - (rule.zero ?? 0)) > (rule.least ?? 0) + slack;
		return !there;
	};
	const offLine = pairs
		.filter((pair) => off(pair))
		.map((pair) => `${pair.key} (${String(pair.value)}) is drawn at ${String(pair.at)}`);
	const ticks = axisOff(scale?.fitted, rule.axis, slack);
	return [...failures, ...outOfOrder(free, slack), ...flat, ...offLine, ...ticks];
}
