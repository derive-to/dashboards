import { exactText, halfwayDigits } from "../data/digits";
import { textOrder } from "../data/rows";
import type { Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, firstFew, focusSaid, hollowSaid, shownOf, summary, whyListed } from "../describe";
import { lazyStop } from "../scene/lazy";
import type { HoverItem, HoverStop, UnseenRow } from "../scene/types";
import { medianAll, type Placed, type SwarmRow, type Unplaced } from "./swarm-data";
import { colorOf, type SwarmAt } from "./swarm-marks";
import type { SwarmDot } from "./swarm-place";

// A swarm in words: what it is of, how many points in how many groups, their median, the
// lowest and the highest (by name, as written; or the value, and the points that read as it),
// each row's median when its line is drawn and not named, how many points each dot stands for
// when the dots are handfuls, what is in focus, what had no value, and, sized, what was drawn
// hollow for a size it lacks or has below zero. And what a pointer finds at a dot: its name,
// its value, its size (one below zero said so) and its group; at a handful, how many points it
// holds, the span of their values, and its group.

/** What a swarm's words are written with: its measures, and the keys in focus. */
export type Wording = {
	measure: Measure;
	/** The measure the dots' sizes show, when they show one. */
	size?: Measure | undefined;
	focus: readonly string[] | undefined;
	/** The rows whose medians are drawn as lines but not named over them: the summary names each. */
	medians: readonly SwarmRow[];
};

/** What a swarm's summary speaks of: the points that can be drawn, how many were given, its rows, and how many points a dot stands for. */
export type Swarmed = {
	all: readonly Placed[];
	/** The points in the rows drawn: those a sized swarm may draw hollow. */
	drawn: readonly Placed[];
	/** The points given with no value, in the order of their keys. */
	unplaced: readonly Unplaced[];
	given: number;
	rows: number;
	grouped: boolean;
	count: number;
};

/** A point's value as written, with every digit given. */
type Written = (p: Placed) => string;

/**
 * The points at one end that read as the end's value (`end`), from that end in. A point of the
 * same value and digits as the one before it reads alike, and is not written again.
 */
function tiedAt(all: readonly Placed[], way: 1 | -1, at: { end: string; written: Written }) {
	const nth = (i: number) => (way > 0 ? all[all.length - 1 - i] : all[i]);
	const tied: Placed[] = [];
	for (let i = 0; i < all.length; i++) {
		const one = nth(i);
		const last = tied.at(-1);
		if (one === undefined) break;
		const same = one.value === last?.value && one.digits.value === last.digits.value;
		if (!same && at.written(one) !== at.end) break;
		tied.push(one);
	}
	return tied;
}

/**
 * "Lowest: name, value" or "Highest: name, value", as written with every digit given; where
 * points tie there as written, the value and the points that read as it, in the order of their
 * keys, the first few named and the rest counted: "Highest: 94 (Amber, Birch)". The points are in
 * placing order (`placeOrder`), by the digits given where a float cannot tell them apart, so the
 * ends are the points first and last.
 */
function endSaid(
	all: readonly Placed[],
	way: 1 | -1,
	at: { end: string; written: Written },
): string | undefined {
	const tied = tiedAt(all, way, at);
	const [top] = tied;
	const what = way > 0 ? "Highest" : "Lowest";
	if (top === undefined) return;
	if (tied.length === 1) return `${what}: ${top.label}, ${at.end}`;
	const named = firstFew(
		tied.toSorted((a, b) => textOrder(a.key, b.key)),
		(p) => p.label,
	);
	return `${what}: ${at.end} (${named})`;
}

/**
 * The lowest and the highest (`endSaid`), when the two read apart: nothing of one point, or of
 * points that all read alike, which the median says.
 */
function endsSaid(all: readonly Placed[], measure: Measure) {
	const written: Written = (p) => exactText(p.value, p.digits.value, measure);
	const [first, last] = [all[0], all.at(-1)];
	if (first === undefined || last === undefined) return { lowest: undefined, highest: undefined };
	const ends = { low: written(first), high: written(last) };
	if (ends.low === ends.high) return { lowest: undefined, highest: undefined };
	return {
		lowest: endSaid(all, -1, { end: ends.low, written }),
		highest: endSaid(all, 1, { end: ends.high, written }),
	};
}

/**
 * The median of all the points as written: with every digit when the middle point, or either
 * of the two middle points, came as decimal text, as the lowest and the highest are written;
 * halfway between two, added and halved exactly.
 */
function medianWritten(all: readonly Placed[], measure: Measure): string {
	const low = all[Math.floor((all.length - 1) / 2)];
	const high = all[Math.floor(all.length / 2)];
	const median = medianAll(all);
	if (low === undefined || high === undefined) return measure.text(median);
	const digits =
		low === high
			? low.digits.value
			: halfwayDigits(
					{ value: low.value, digits: low.digits.value },
					{ value: high.value, digits: high.digits.value },
				);
	return exactText(median, digits, measure);
}

/** Each row's median, when the picture draws its line and does not name it: "Medians: Billing 3.2h, Platform 14.0h". */
function mediansSaid(rows: readonly SwarmRow[], measure: Measure): string | undefined {
	if (rows.length === 0) return undefined;
	return `Medians: ${rows.map((row) => `${row.label} ${medianWritten(row.points, measure)}`).join(", ")}`;
}

/** How many points and rows the swarm was given: "120 points in 5 groups, 3 shown". */
function countSaid(data: Swarmed, shown: number): string {
	const points = counted(data.given, "point");
	return data.grouped ? `${points} in ${shownOf(data.rows, shown, "group")}` : points;
}

/**
 * The points a sized swarm draws hollow: those with no size, counted, and those whose size is
 * below zero, each by name with its size as written (`hollowSaid`). None when it draws no size.
 */
function hollowOf(all: readonly Placed[], size: Measure | undefined) {
	if (size === undefined) return [];
	const below = all.flatMap((p) =>
		p.below === undefined ? [] : [`${p.label}, ${exactText(p.below, p.digits.size, size)}`],
	);
	const none = all.filter((p) => p.size === undefined && p.below === undefined).length;
	return hollowSaid({ none, below }, size.label);
}

/**
 * What a swarm says of its points that hangs on no size: their median, the lowest and the
 * highest, and each point's place in placing order by its key, to name the points in focus in
 * that order. Worked out once a list of points (`once`): a resize walks none of them for it.
 */
export type SwarmSaid = {
	median: string | undefined;
	lowest: string | undefined;
	highest: string | undefined;
	places: ReadonlyMap<string, number>;
};

/** What a swarm says of its points that hangs on no size (`SwarmSaid`). */
export function swarmSaid(all: readonly Placed[], measure: Measure): SwarmSaid {
	return {
		median: all.length === 0 ? undefined : `Median: ${medianWritten(all, measure)}`,
		...endsSaid(all, measure),
		places: new Map(all.map((p, i) => [p.key, i])),
	};
}

/** The names of the points in focus that have a dot, in placing order. */
function focusedOf(all: readonly Placed[], keys: ReadonlySet<string>, said: SwarmSaid): string[] {
	return [...keys]
		.flatMap((key) => {
			const i = said.places.get(key);
			const point = i === undefined ? undefined : all[i];
			return i === undefined || point === undefined ? [] : [{ i, label: point.label }];
		})
		.toSorted((a, b) => a.i - b.i)
		.map((one) => one.label);
}

/** The swarm in words, from the same points and rows as the picture. */
export function describeSwarm(
	data: Swarmed,
	at: Wording & { shown: number; said: SwarmSaid },
): string {
	const { all, measure } = { ...data, measure: at.measure };
	const drawn = at.shown > 0;
	const sized = drawn ? at.size : undefined;
	const keys = new Set(at.focus ?? []);
	// Every point in focus is named, one with no value too, which has no dot to show it, those
	// in the order of their keys, so the points in any order say the same.
	const focused = [
		...focusedOf(all, keys, at.said),
		...data.unplaced.filter((p) => keys.has(p.key)).map((p) => `${p.label} (no value)`),
	];
	return summary(
		[
			`Swarm of ${measure.label}`,
			countSaid(data, at.shown),
			sized === undefined ? undefined : `sized by ${sized.label}`,
			drawn && data.count > 1 ? `each dot stands for ${String(data.count)}` : undefined,
		],
		[
			at.said.median,
			mediansSaid(at.medians, measure),
			at.said.lowest,
			at.said.highest,
			focusSaid([...new Set(focused)]),
			whyListed("none", data.unplaced, (p) => p.label),
			...hollowOf(data.drawn, sized),
		],
	);
}

/**
 * The points with no value as rows of the reader's table, after the dots, in the order of their
 * keys: each says it has no value where its value would be (the column `value` names, as the
 * dots' values are keyed), and its group where the rows are groups.
 */
export function unplacedRows(
	unplaced: readonly Unplaced[],
	at: { value: string; grouped: boolean; words: AllWords },
): UnseenRow[] {
	const { words } = at;
	return unplaced.map((p) => ({
		key: p.key,
		title: p.label,
		items: [
			{ key: at.value, value: words.unvalued },
			...(at.grouped ? [{ key: "group", value: p.group ?? words.swarm.ungrouped }] : []),
		],
	}));
}

/** The title of a dot's stop: its point's name, or how many points a handful holds. */
const titleOf = (one: SwarmDot, at: Pick<SwarmAt, "words" | "unit">) =>
	one.points.length === 1 ? one.first.label : at.words.swarm.handful(one.points.length, at.unit);

/** What a dot's value is written as: its point's value, or a handful's lowest to highest. */
function writtenOf(one: SwarmDot, measure: Measure, words: SwarmAt["words"]): string {
	const last = one.points.at(-1) ?? one.first;
	const low = exactText(one.first.value, one.first.digits.value, measure);
	const high = exactText(last.value, last.digits.value, measure);
	return one.points.length === 1 || low === high ? low : words.histogram.range(low, high);
}

/**
 * A dot's size as a pointer is told it, when the dots show sizes: its size, or one below zero
 * with the words every kind says that by; nothing for a point with none, or a handful.
 */
function sizeTold(
	one: SwarmDot,
	at: SwarmAt & { size: Measure | undefined },
): { value: string; aside?: string } | undefined {
	const { first } = one;
	const given = first.size ?? first.below;
	if (at.size === undefined || given === undefined || one.points.length > 1) return undefined;
	const value = exactText(given, first.digits.size, at.size);
	return first.below === undefined ? { value } : { value, aside: at.words.belowZero };
}

/**
 * What a pointer finds at a dot: its name, its value, its size when it shows one (one below zero
 * said so), and its row's name when the rows are groups; at a handful, how many points it holds
 * and the span of their values. Each item carries the dot's radius, so the lit ring goes round
 * the whole of it; its values are written only when the stop is first read.
 */
export function stopOf(one: SwarmDot, at: SwarmAt & { size: Measure | undefined }): HoverStop {
	const color = colorOf(one, at);
	const item = (key: string, label: string, value: string): HoverItem => ({
		key,
		label,
		value,
		color,
		x: one.x,
		y: one.y,
		r: one.r,
	});
	const row = at.layout.kept[one.slot];
	const alone = one.points.length === 1;
	return lazyStop({ key: one.key, x: one.x, y: one.y, r: one.r, title: titleOf(one, at) }, () => {
		const size = sizeTold(one, at);
		return [
			item(alone ? "value" : "range", at.measure.label, writtenOf(one, at.measure, at.words)),
			...(size === undefined
				? []
				: [{ ...item("size", at.size?.label ?? "", size.value), ...size }]),
			...(at.layout.grouped && row !== undefined
				? [{ ...item("group", at.words.swarm.group, row.label), describes: true as const }]
				: []),
		];
	});
}
