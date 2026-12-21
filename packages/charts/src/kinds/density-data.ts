import {
	type Band,
	type Banding,
	bandsOf,
	countsIn,
	curveCount,
	FEWEST,
	medianOf,
	onePoint,
	sortedOf,
} from "../data/bands";
import { type Checked, drawable } from "../data/clean";
import { said } from "../data/format";
import { type Kept, once } from "../data/remember";
import type { ValueIn } from "../data/types";
import type { SwarmPoint } from "./swarm-data";

// What a density chart reads of its points: the groups they fall into, in the order given, each
// with the values it can draw; and, for a width, the bands all the groups share and each
// group's count and share in every one. A group's curve is drawn from those shares and a
// pointer is told them, so the picture and the words cannot disagree. There is no kernel and no
// bandwidth: nothing is drawn that a count does not carry.

/** Fewer values than this make no curve: the rule every chart of a spread shares. */
export { FEWEST } from "../data/bands";

/** Curves are filled for three groups at most: under more, the fills run to one grey wash. */
const FILLED = 3;

/** When this share of all the values falls in one band, the chart shows no shape and says so. */
const CROWDED = 0.9;

/** The key of the one curve of points in no group, as every kind keys its one value. */
const ALONE = "value";

/**
 * A group of a density chart: its name, the values it can draw in the order given, and its
 * place among the groups, which is its place in the palette. Points in no group are one group
 * with no name: among named groups it stands last, under the words' name for it.
 */
export type Group = {
	key: string;
	label: string;
	values: readonly number[];
	place: number;
	/** The palette place its points ask for, when any does. */
	slot: number | undefined;
	/** Whether a host named it: the points in no group were not. */
	named: boolean;
};

/** A density chart's points as read: their groups, every value that can be drawn, and how many points were given. */
export type Read = {
	groups: readonly Group[];
	all: readonly number[];
	given: number;
	/** Whether any group has a name: the groups are then told apart, each in its own colour. */
	grouped: boolean;
};

/** Each list of points as read, while it holds what it held (`once`, by the list as checked): a resize reads it no more. */
const READ: Kept<Checked<readonly SwarmPoint<ValueIn>[]>, Read> = new WeakMap();

/**
 * The values that can be drawn, by group: each named group's in the order the groups first come,
 * and those of no group; and the palette place each named group's points ask for, the first given.
 */
function byGroup(points: readonly SwarmPoint<ValueIn>[]) {
	const named = new Map<string, number[]>();
	const slots = new Map<string, number>();
	const loose: number[] = [];
	for (const [i, point] of points.entries()) {
		const value = drawable(point.value, "points[#].value", i);
		const name = said(point.group);
		if (value === null) continue;
		const into = name === undefined ? loose : (named.get(name) ?? []);
		into.push(value);
		if (name === undefined) continue;
		named.set(name, into);
		if (point.slot !== undefined && !slots.has(name)) slots.set(name, point.slot);
	}
	return { named, slots, loose };
}

/**
 * The points read: a point with no value, or NaN, is in no group's values and is counted as
 * missing; an empty group's name is no group. `ungrouped` names the points in no group when
 * others are in one.
 */
export function readOf(checked: Checked<readonly SwarmPoint<ValueIn>[]>, ungrouped: string): Read {
	return once(READ, checked, [ungrouped], () => {
		const { named, slots, loose } = byGroup(checked.data);
		const grouped = named.size > 0;
		const groups = [...named].map(
			([name, values], place): Group => ({
				key: name,
				label: name,
				values,
				place,
				slot: slots.get(name),
				named: true,
			}),
		);
		const rest: Group = {
			key: grouped ? "" : ALONE,
			label: grouped ? ungrouped : "",
			values: loose,
			place: groups.length,
			slot: undefined,
			named: false,
		};
		const all = [...groups, ...(loose.length > 0 ? [rest] : [])];
		return {
			groups: all,
			all: all.flatMap((group) => group.values),
			given: checked.data.length,
			grouped,
		};
	});
}

/**
 * A group counted in the bands all share: how many of its values each band holds, its median,
 * whether it has values enough for a curve, and whether its curve is filled.
 */
export type Counted = Group & {
	counts: readonly number[];
	median: number | undefined;
	curved: boolean;
	filled: boolean;
};

/** The band most of the values fall in, and their share of all the values. */
type Crowd = { band: Band; share: number };

/** The points cut into bands for a width: the bands, each group counted in them, and what the whole says. */
export type Spread = {
	bands: readonly Band[];
	/** Whether every value reads alike: one band of one value, which no curve can be drawn of. */
	point: boolean;
	groups: readonly Counted[];
	/** The tallest share any curve reaches: the top of the plot. None with no curve. */
	top: number;
	/** The one band nine tenths of the values or more fall in, when they do. */
	crowd: Crowd | undefined;
};

/** A band's share of a group's values: its count over the group's count. */
export const shareOf = (group: Counted, band: number): number =>
	(group.counts[band] ?? 0) / Math.max(1, group.values.length);

/** The groups whose curves are filled: the largest, to the most that fills are told apart at; ties to the first given. */
function filledOf(curved: readonly Group[]): ReadonlySet<Group> {
	const largest = curved.toSorted((a, b) => b.values.length - a.values.length || a.place - b.place);
	return new Set(largest.slice(0, FILLED));
}

/** The band that holds the most of some values, with its share of them, when that is nine tenths or more. */
function crowdOf(all: readonly number[], bands: readonly Band[]): Crowd | undefined {
	const counts = countsIn(sortedOf(all), bands);
	const most = Math.max(0, ...counts);
	const band = bands[counts.indexOf(most)];
	const share = most / Math.max(1, all.length);
	return band === undefined || share < CROWDED ? undefined : { band, share };
}

/**
 * The points cut into the bands their values share (`bandsOf`, made from every group's values
 * together) for a width, and each group counted in them. A group has a curve when it has values
 * enough and the values do not all read alike. The bands are about as many as the curves ask
 * for (`curveCount`), fewer than a histogram's bars: with no group to draw a curve of, as many
 * as a histogram's.
 */
export function spreadOf(read: Read, at: Omit<Banding, "count">): Spread {
	const enough = read.groups.filter((group) => group.values.length >= FEWEST);
	const all = sortedOf(read.all);
	const count = curveCount(
		all,
		enough.map((group) => sortedOf(group.values)),
	);
	const bands = bandsOf(all, { ...at, count });
	const point = onePoint(bands, at.text);
	const curved = point ? [] : enough;
	const filled = filledOf(curved);
	const groups = read.groups.map(
		(group): Counted => ({
			...group,
			counts: countsIn(sortedOf(group.values), bands),
			median: medianOf(group.values),
			curved: curved.includes(group),
			filled: filled.has(group),
		}),
	);
	const shares = groups.flatMap((group) =>
		group.curved ? bands.map((_band, i) => shareOf(group, i)) : [],
	);
	return {
		bands,
		point,
		groups,
		top: Math.max(0, ...shares),
		crowd: point ? undefined : crowdOf(read.all, bands),
	};
}
