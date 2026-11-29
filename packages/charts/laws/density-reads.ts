import type { Scene, SwarmPoint, Value } from "../src/index";
import { holds } from "./histogram-bins";
import { of, stopsOf } from "./scene";
import type { Painted } from "./scene-reads";

// What the laws of a density chart owe and read. What is owed is worked out from the points
// given: the groups in the order given with the values each can draw, which have values enough
// for a curve, which curves are filled, how many of a group's values a band holds and what
// share of the group that is, and where a curve must stand for it. What is read is read off the
// scene: the bands from the pointer's stops (under a measure that writes numbers as they are),
// the counts a stop says, the curves' paths.

/** Fewer values than this have no curve, and three curves at most are filled: the kind's rules, stated here apart from `src`. */
export const FEWEST = 30;
const FILLED = 3;

/** The share of all the values in one band at which the chart says it shows no shape. */
const CROWDED = 0.9;

/** How many colours the palette has: a group past them is grey. */
const SIX = 6;

/** A group as the data gives it: its key, its name, its values that can be drawn, and its place in the order given. */
export type Owed = { key: string; label: string; values: number[]; place: number; named: boolean };

/** A point's value when it can be drawn: not missing, and finite. */
const drawable = (value: Value): number[] =>
	value !== null && Number.isFinite(value) ? [value] : [];

/**
 * The groups of some points, in the order their names first come, each with the values it can
 * draw; the points in no group last (an empty name is none), under the words for them when
 * others are in a group, and keyed as the chart's one value when none is.
 */
export function groupsIn(points: readonly SwarmPoint<Value>[]): Owed[] {
	const valued = points.flatMap((p) => drawable(p.value).map((value) => ({ ...p, value })));
	const names = [
		...new Set(valued.flatMap((p) => ((p.group ?? "") === "" ? [] : [p.group ?? ""]))),
	];
	const named = names.map((name, place) => ({
		key: name,
		label: name,
		values: valued.filter((p) => p.group === name).map((p) => p.value),
		place,
		named: true,
	}));
	const loose = valued.filter((p) => (p.group ?? "") === "").map((p) => p.value);
	if (loose.length === 0) return named;
	const alone = named.length === 0;
	return [
		...named,
		{
			key: alone ? "value" : "",
			label: alone ? "" : "No group",
			values: loose,
			place: named.length,
			named: false,
		},
	];
}

/** Every value some groups can draw. */
export const valuesIn = (groups: readonly Owed[]) => groups.flatMap((group) => group.values);

/** Whether every value reads as one value in the measure's words: there is then no shape, and no curve. */
export function alike(groups: readonly Owed[], text: (value: number) => string): boolean {
	const all = valuesIn(groups);
	return all.length > 0 && text(Math.min(...all)) === text(Math.max(...all));
}

/** The groups owed a curve: those of thirty values or more, when the values do not all read alike. */
export const curvedIn = (groups: readonly Owed[], text: (value: number) => string): Owed[] =>
	alike(groups, text) ? [] : groups.filter((group) => group.values.length >= FEWEST);

/** The curved groups owed a fill, in the order given: the three with the most values, ties to the first given. */
export function filledIn(curved: readonly Owed[]): Owed[] {
	const largest = new Set(
		curved
			.toSorted((a, b) => b.values.length - a.values.length || a.place - b.place)
			.slice(0, FILLED),
	);
	return curved.filter((group) => largest.has(group));
}

/**
 * The colour each group owes, as the laws' palette rule reads it (`paintsOff`): a named group's
 * place in the palette counted on from the chart's slot, in the order given; grey past the
 * palette's six, and for the points in no group among named groups.
 */
export const paintedOf = (groups: readonly Owed[], slot: number): Painted[] =>
	groups.map((group) => {
		const grouped = groups.some((one) => one.named);
		const grey = group.place >= SIX || (grouped && !group.named);
		return { keys: [group.key], ...(grey ? { other: true } : { slot: slot + group.place }) };
	});

/** A band as a stop gives it, under a measure that writes numbers as they are: its key and its two edges. */
export type Read = { key: string; from: number; to: number };

/** The bands read back from the stops. */
export const bandsIn = (scene: Scene): Read[] =>
	stopsOf(scene).map((stop) => {
		const [from = "", to = from] = stop.title.split(" to ");
		return { key: stop.key, from: Number(from), to: Number(to) };
	});

/** How many of a group's values each band holds: a value is in a band from its lower edge up to its upper, which only the last holds. */
export const countsOwed = (group: Owed, bands: readonly Read[]): number[] =>
	bands.map((band, i) => group.values.filter((v) => holds(band, v, i === bands.length - 1)).length);

/** A number as a count is written in English: "1,200". */
const counted = (count: number) => count.toLocaleString("en-US");

/**
 * What each stop says of a group, read back: its share as written, and the count and the total
 * its aside names ("74 of 412"). A stop that says nothing of the group gives nothing.
 */
export const saidOf = (scene: Scene, key: string) =>
	stopsOf(scene).map((stop) => {
		const item = stop.items.find((one) => one.key === key);
		const found = /^(?<count>[\d,]+) of (?<total>[\d,]+)$/u.exec(item?.aside ?? "");
		const number = (text: string | undefined) => Number((text ?? "NaN").replaceAll(",", ""));
		return {
			share: item?.value,
			count: number(found?.groups?.count),
			total: number(found?.groups?.total),
			at: item === undefined ? undefined : { x: item.x, y: item.y },
		};
	});

/** The run of values across the plot, from the data: the bands' own, out to every cut-off that is a number. */
function runOf(bands: readonly Read[], levels: readonly number[]) {
	const ends = [bands[0]?.from ?? 0, bands.at(-1)?.to ?? 0, ...levels];
	return { low: Math.min(...ends), high: Math.max(...ends) };
}

/** A value's place across the plot, from the data. */
export function placeAcross(scene: Scene, bands: readonly Read[], levels: readonly number[]) {
	const { low, high } = runOf(bands, levels);
	return (value: number) => scene.plot.x + ((value - low) / (high - low)) * scene.plot.width;
}

/**
 * The points a group's curve owes: the foot at the first band's lower edge, its share of the
 * group in each band at the band's middle, as tall as that share beside the tallest share any
 * curve has (`top`), and the foot again at the last band's upper edge.
 */
export function curveOwed(
	scene: Scene,
	group: Owed,
	at: { bands: readonly Read[]; levels: readonly number[]; top: number },
) {
	const { bands } = at;
	const { plot } = scene;
	const foot = plot.y + plot.height;
	const across = placeAcross(scene, bands, at.levels);
	const counts = countsOwed(group, bands);
	const [first, last] = [bands[0], bands.at(-1)];
	if (first === undefined || last === undefined) return [];
	return [
		{ x: across(first.from), y: foot },
		...bands.map((band, i) => ({
			x: across(band.from + (band.to - band.from) / 2),
			y: foot - ((counts[i] ?? 0) / group.values.length / at.top) * plot.height,
		})),
		{ x: across(last.to), y: foot },
	];
}

/** The tallest share any of some groups has in any band: the top of the plot. */
export const topOwed = (groups: readonly Owed[], bands: readonly Read[]) =>
	Math.max(
		...groups.flatMap((group) => countsOwed(group, bands).map((n) => n / group.values.length)),
	);

/** A curve's line, by its group's key; none when the group has none. */
export const lineOf = (scene: Scene, key: string) =>
	of(scene, "line", "path").find((line) => line.key === key);

/** The keys of the curves drawn, lines and fills, in drawing order. */
export const curvesIn = (scene: Scene) => ({
	lines: of(scene, "line", "path").map((line) => line.key),
	fills: of(scene, "wash", "path").map((fill) => fill.key),
});

/** How each curved group is named in the legend, as owed: its name's first letters at the least, and its count after a dot. */
export const legendOwed = (curved: readonly Owed[]) =>
	curved.map((group) => ({
		starts: group.label.slice(0, 2),
		ends: ` · ${counted(group.values.length)}`,
	}));

/**
 * Whether the summary says that most of the values fall in one band, and whether they do: nine
 * tenths or more of every value given, in one of the bands read.
 */
export function crowding(scene: Scene, groups: readonly Owed[], bands: readonly Read[]) {
	const all = valuesIn(groups);
	const fullest = Math.max(
		0,
		...bands.map((band, i) => all.filter((v) => holds(band, v, i === bands.length - 1)).length),
	);
	return {
		said: scene.summary.includes("of values fall in one band"),
		owed: bands.length > 0 && fullest / all.length >= CROWDED,
	};
}

/** The groups the summary says have too few values for a curve, as it names them: "Trial (8)". */
export function fewSaid(summary: string): string | undefined {
	return /Too few for a curve: (?<named>[^.]*)\./u.exec(summary)?.groups?.named;
}

/** The groups owed that sentence, as it names its first four: each by name with its count. */
export const fewOwed = (groups: readonly Owed[]) =>
	groups
		.filter((group) => group.values.length < FEWEST)
		.map((group) => `${group.label} (${counted(group.values.length)})`);
