import { exactText } from "../data/digits";
import { topAsWritten } from "../data/format";
import type { Measure } from "../data/types";
import { counted, focusSaid, noValue, shownOf, summary } from "../describe";
import { lazyStop } from "../scene/lazy";
import type { HoverItem, HoverStop } from "../scene/types";
import { medianAll, type Placed, type SwarmRow, textOrder } from "./swarm-data";
import { colorOf, type SwarmAt } from "./swarm-marks";
import type { SwarmDot } from "./swarm-place";

// A swarm in words: what it is of, how many points in how many groups, their median, the
// lowest and the highest (by name, as written, and only when one reads apart from the next),
// each row's median when its line is drawn and not named, how many points each dot stands for
// when the dots are handfuls, what is in focus, and what had no value. And what a pointer finds
// at a dot: its name, its value, its size and its group; at a handful, how many points it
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
	/** The points given with no value, by key and name. */
	unplaced: readonly { key: string; label: string }[];
	given: number;
	rows: number;
	grouped: boolean;
	count: number;
};

/** "Lowest: name, value" or "Highest: name, value"; nothing when the top two read alike. */
function endSaid(all: readonly Placed[], way: 1 | -1, measure: Measure): string | undefined {
	const top = topAsWritten(
		all,
		(p) => way * p.value,
		(v) => measure.text(way * v),
	);
	const what = way > 0 ? "Highest" : "Lowest";
	if (top === undefined) return undefined;
	return `${what}: ${top.label}, ${exactText(top.value, top.digits.value, measure)}`;
}

/** Each row's median, when the picture draws its line and does not name it: "Medians: Billing 3.2h, Platform 14.0h". */
function mediansSaid(rows: readonly SwarmRow[], measure: Measure): string | undefined {
	if (rows.length === 0) return undefined;
	return `Medians: ${rows.map((row) => `${row.label} ${measure.text(row.median)}`).join(", ")}`;
}

/** How many points and rows the swarm was given: "120 points in 5 groups, 3 shown". */
function countSaid(data: Swarmed, shown: number): string {
	const points = counted(data.given, "point");
	return data.grouped ? `${points} in ${shownOf(data.rows, shown, "group")}` : points;
}

/** The swarm in words, from the same points and rows as the picture. */
export function describeSwarm(data: Swarmed, at: Wording & { shown: number }): string {
	const { all, measure } = { ...data, measure: at.measure };
	const drawn = at.shown > 0;
	const sized = drawn ? at.size : undefined;
	const keys = new Set(at.focus ?? []);
	// Every point in focus is named, one with no value too, which has no dot to show it, those
	// in the order of their keys, so the points in any order say the same.
	const focused = [
		...all.filter((p) => keys.has(p.key)).map((p) => p.label),
		...data.unplaced
			.filter((p) => keys.has(p.key))
			.toSorted((a, b) => textOrder(a.key, b.key) || textOrder(a.label, b.label))
			.map((p) => `${p.label} (no value)`),
	];
	return summary(
		[
			`Swarm of ${measure.label}`,
			countSaid(data, at.shown),
			sized === undefined ? undefined : `sized by ${sized.label}`,
			drawn && data.count > 1 ? `each dot stands for ${String(data.count)}` : undefined,
		],
		[
			all.length === 0 ? undefined : `Median: ${measure.text(medianAll(all))}`,
			mediansSaid(at.medians, measure),
			endSaid(all, -1, measure),
			endSaid(all, 1, measure),
			focusSaid([...new Set(focused)]),
			noValue(data.given - all.length, "point"),
			noValue(
				sized === undefined ? 0 : all.filter((p) => p.size === undefined).length,
				"point with no size",
				"points with no size",
			),
		],
	);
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
 * What a pointer finds at a dot: its name, its value, its size when it shows one, and its row's
 * name when the rows are groups; at a handful, how many points it holds and the span of their
 * values. Each item carries the dot's radius, so the lit ring goes round the whole of it; its
 * values are written only when the stop is first read.
 */
export function stopOf(one: SwarmDot, at: SwarmAt & { size: Measure | undefined }): HoverStop {
	const color = colorOf(one, at);
	const { first } = one;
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
	return lazyStop({ key: one.key, x: one.x, y: one.y, r: one.r, title: titleOf(one, at) }, () => [
		item(alone ? "value" : "range", at.measure.label, writtenOf(one, at.measure, at.words)),
		...(at.size === undefined || first.size === undefined || !alone
			? []
			: [item("size", at.size.label, exactText(first.size, first.digits.size, at.size))]),
		...(at.layout.grouped && row !== undefined
			? [item("group", at.words.swarm.group, row.label)]
			: []),
	]);
}
