import { widestReach } from "../marks/dot";
import { largestSize, sizedRadii } from "../scale/sized";
import type { Place } from "../scale/value";
import { type Band, bandsOf, fitsRoom, type Room, tallestPile } from "./swarm-bands";
import type { SwarmRow } from "./swarm-data";
import { type Alone, aloneWays, type Held, heldOf, mostFolded, nextCount } from "./swarm-hand";
import { type Across, largestFitting, type Piled, pile, pileHeight } from "./swarm-pile";

// Where a swarm's dots go once its rows and its axis are known: each dot at its value across,
// piled up and down in its row, all at one radius, the largest at which every row's pile fits
// when the plot's height is shared out by what each row's pile needs. With sizes, the radius
// found is the largest dot's, and each dot's area is in proportion to its size, never smaller
// than the least radius (`sizedRadii`, the scatter's rule).
// When even the least does not fit, the rows first give up their lanes for the median's words,
// and only when that is not enough does each dot stand for a handful of points (`swarm-hand.ts`),
// each no wider than the least dot, so every dot holds the points it stands for.

/** The least and the most a dot's radius is, unsized: it falls as the dots grow many. */
const RADIUS = { least: 2.5, most: 5.5 } as const;
/** The most a sized dot's radius is: the largest size's, where there is room for it. */
const SIZED_MOST = 14;
/**
 * Sizes are drawn only when the largest dot can be at least this much wider than the smallest:
 * any less and every dot looks alike, and the chart would claim a size it does not show.
 */
const TOLD_APART = 2;

/** The widest a dot may be: what the plot keeps at each end so a dot at an end is drawn whole. */
export const widestRadius = (sized: boolean) => (sized ? SIZED_MOST : RADIUS.most);

/** A dot placed: the points it stands for, its row's slot, its place, its radius, and how it is drawn. */
export type SwarmDot = Held & {
	key: string;
	slot: number;
	x: number;
	y: number;
	r: number;
	/** Sized, a point with no size; in handfuls, a dot that stands for fewer than the rest. */
	hollow: boolean;
};

/**
 * What the dots are placed in: every row and the rows drawn, where values sit across, the height
 * they share, and which points stand alone.
 */
export type Rows = {
	/** Every row of the swarm, drawn or not: the same list while its points are, what the last width's handful is kept by. */
	every: readonly SwarmRow[];
	kept: readonly SwarmRow[];
	x: Place;
	room: Room;
	width: number;
	focus: ReadonlySet<string> | undefined;
	ends: boolean;
};

/**
 * How the dots are drawn: how many points each stands for, which, its largest radius, the
 * largest size when they show sizes (`largestSize`), drawn at that radius, and how tall each
 * row's lane for the median's words is (none when they are not written).
 */
type Plan = {
	count: number;
	held: Held[][];
	top: number;
	largest: number | undefined;
	lane: number;
};

/** The largest radius dots are tried at, and the size a dot is that large at when they show sizes. */
type Sizing = { top: number; largest: number | undefined };

/**
 * Each point's radius when the largest is `top`: one size for all, or each by its size, its
 * area in proportion up to `top`, never under the least radius (`sizedRadii`, as a scatter sizes).
 */
function radiiAt({ top, largest }: Sizing) {
	if (largest === undefined) return () => top;
	const scale = sizedRadii(largest, { least: RADIUS.least, most: top });
	const plain = (RADIUS.least + top) / 2;
	return (held: Held) => (held.first.size === undefined ? plain : scale(held.first.size));
}

/** A row's dots, where each goes across and how wide it is, by its radius (`radiiAt`). */
const acrossOf = (rows: Rows, dots: readonly Held[], radius: (held: Held) => number) =>
	dots.map((one): Across => {
		const r = radius(one);
		return { x: rows.x(one.value), r, reach: widestReach(r) - r };
	});

/** Every row's dots piled, no larger than `top`. */
function piledAt(rows: Rows, held: readonly Held[][], at: Sizing) {
	const radius = radiiAt(at);
	return held.map((dots) => {
		const across = acrossOf(rows, dots, radius);
		return { across, piled: pile(across) };
	});
}

/**
 * Whether every row's pile fits when the rows share the height by need. A row's pile stops
 * once it is taller than any one row's may be (`tallestPile`), and the rows after a pile that
 * cannot fit are not piled: only a pile that fits is built whole.
 */
function fitsAt(rows: Rows, held: readonly Held[][], at: Sizing): boolean {
	const radius = radiiAt(at);
	const most = tallestPile(held.length, rows.room);
	const heights: number[] = [];
	for (const dots of held) {
		const height = pileHeight(acrossOf(rows, dots, radius), most);
		if (height > most) return false;
		heights.push(height);
	}
	return fitsRoom(heights, rows.room);
}

/** The largest top radius at which the dots fit, sized up to this largest size or not sized. */
const topFor = (rows: Rows, held: readonly Held[][], largest?: number) =>
	largestFitting({ least: RADIUS.least, most: widestRadius(largest !== undefined) }, (top) =>
		fitsAt(rows, held, { top, largest }),
	);

/**
 * The rows' dots when each stands for `count` points, the chosen ones alone, each handful no
 * wider across than the least dot, which every dot is at least: so each dot holds its points.
 */
const heldAt = (rows: Rows, count: number, alone: Alone) =>
	rows.kept.map((row) =>
		heldOf(row, { count, alone: alone(row), across: { x: rows.x, width: 2 * RADIUS.least } }),
	);

/** A handful: which way of choosing the points that stand alone (its place in `aloneWays`), and how many points a dot stands for. */
type Handful = { way: number; count: number };

/**
 * The handful each swarm's rows settled on at the width drawn last, by every row: where the
 * search at the next width starts. Only the last is kept.
 */
const SETTLED = new WeakMap<readonly SwarmRow[], Handful>();

/** The counts a dot may stand for, smallest first, up to the first that folds all a row may fold: past it, a larger changes nothing. */
function countsUpTo(folded: number): number[] {
	const counts: number[] = [];
	for (let count = 2; ; count = nextCount(count)) {
		counts.push(count);
		if (count >= folded) return counts;
	}
}

/**
 * The first of some counts, smallest first, at which the dots fit, searched from the one at
 * `start`: a larger count makes no more dots and does not fit worse (a law draws a swarm at one
 * size after others and finds the same picture), so from one that fits it steps down while the
 * one under it fits too, and from one that does not it steps up until one does. None when none
 * fits. From the first count, it is the plain search.
 */
function firstFitting(
	counts: readonly number[],
	start: number,
	fits: (count: number) => boolean,
): number | undefined {
	let at = Math.min(Math.max(start, 0), counts.length - 1);
	if (fits(counts[at] ?? 0)) {
		while (at > 0 && fits(counts[at - 1] ?? 0)) at -= 1;
		return counts[at];
	}
	return counts.slice(at + 1).find((count) => fits(count));
}

/**
 * Where a way's search starts, by the handful the last width settled on: at its count in its
 * own way; at the largest count in a way before it, which fits when any of that way's does; and
 * at the first in a way after it, or with none settled.
 */
function startOf(counts: readonly number[], way: number, last: Handful | undefined): number {
	if (last === undefined || last.way < way) return 0;
	if (last.way > way) return counts.length - 1;
	const at = counts.findIndex((count) => count >= last.count);
	return at < 0 ? counts.length - 1 : at;
}

/** The rows' dots in a handful, kept as where the next width's search starts. */
function settle(rows: Rows, handful: Handful, alone: Alone) {
	SETTLED.set(rows.every, handful);
	return { count: handful.count, held: heldAt(rows, handful.count, alone) };
}

/**
 * The handful the dots are drawn in: the smallest count that fits, keeping the most points alone
 * first; else the last way's largest count, the fewest dots there are. The search starts from
 * the handful the last width settled on, so a resize tries a count or two, not every count from
 * the smallest again: the same handful a search from the smallest finds, as a larger count never
 * fits worse.
 */
function handfulOf(rows: Rows, fits: (held: readonly Held[][]) => boolean) {
	const last = SETTLED.get(rows.every);
	const ways = aloneWays(rows.focus, rows.ends);
	for (const [way, alone] of ways.entries()) {
		const counts = countsUpTo(mostFolded(rows.kept, alone));
		const count = firstFitting(counts, startOf(counts, way, last), (tried) =>
			fits(heldAt(rows, tried, alone)),
		);
		if (count !== undefined) return settle(rows, { way, count }, alone);
	}
	const alone = ways.at(-1) ?? (() => new Set());
	const count = countsUpTo(mostFolded(rows.kept, alone)).at(-1) ?? 2;
	return settle(rows, { way: ways.length - 1, count }, alone);
}

/** The same rows with each row's lane this tall: the median's words over every row, or none. */
const laned = (rows: Rows, lane: number): Rows => ({ ...rows, room: { ...rows.room, lane } });

/** The lanes tried, best first: the rows' own (the median's words, when they can be written), then none. */
const lanesOf = (rows: Rows) => [...new Set([rows.room.lane, 0])];

/** Sized, when the sizes find room to be told apart: with the lanes when they fit, else without. */
function sizedPlan(rows: Rows, ones: Held[][]): Plan | undefined {
	const sizes = rows.kept.flatMap((row) => row.points.flatMap((p) => p.size ?? []));
	if (sizes.length === 0) return undefined;
	const largest = largestSize(sizes);
	for (const lane of lanesOf(rows)) {
		const top = topFor(laned(rows, lane), ones, largest);
		if (top >= TOLD_APART * RADIUS.least) return { count: 1, held: ones, top, largest, lane };
	}
	return undefined;
}

/**
 * The plan: sized when sizes find room to be told apart; else one point a dot, with the lanes
 * when that fits and without them when only that fits; else the smallest handful that fits
 * with no lanes, which takes its lanes back when it fits with them too. A point keeps its own
 * dot before a median keeps its words.
 */
function planOf(rows: Rows, sized: boolean): Plan {
	const ones = heldAt(rows, 1, () => new Set());
	const told = sized ? sizedPlan(rows, ones) : undefined;
	if (told !== undefined) return told;
	const fits = (held: readonly Held[][], lane: number) =>
		fitsAt(laned(rows, lane), held, { top: RADIUS.least, largest: undefined });
	const plan = fits(ones, 0) ? { count: 1, held: ones } : handfulOf(rows, (held) => fits(held, 0));
	const lane = lanesOf(rows).find((one) => fits(plan.held, one)) ?? 0;
	return { ...plan, top: topFor(laned(rows, lane), plan.held), largest: undefined, lane };
}

/** A row's dots set in its pile's box: its pile centred in it, each dot at its height in the pile. */
function rowDots(
	row: { held: readonly Held[]; across: readonly Across[]; piled: Piled },
	at: { band: Band | undefined; slot: number; plan: Plan },
): SwarmDot[] {
	const box = at.band?.pile;
	const { piled } = row;
	const middle =
		box === undefined ? 0 : box.y + (box.height - piled.up - piled.down) / 2 + piled.up;
	return row.held.flatMap((one, i): SwarmDot[] => {
		const place = row.across[i];
		const y = piled.ys[i];
		if (place === undefined || y === undefined) return [];
		const hollow =
			at.plan.largest === undefined
				? one.points.length < at.plan.count
				: one.first.size === undefined;
		const key =
			one.points.length === 1 ? one.first.key : `${one.first.key}…${one.points.at(-1)?.key ?? ""}`;
		return [{ ...one, key, slot: at.slot, x: place.x, y: middle + y, r: place.r, hollow }];
	});
}

/** The dots placed and the rows' bands: how many points a dot stands for, how dots show sizes when they do, and the rows' lane. */
export function dotsOf(rows: Rows, sized: boolean) {
	const plan = planOf(rows, sized);
	const piled = piledAt(rows, plan.held, plan);
	const bands = bandsOf(
		piled.map((row) => row.piled.up + row.piled.down),
		{ ...rows.room, lane: plan.lane },
		rows.width,
	);
	const dots = piled.flatMap((row, slot) =>
		rowDots({ ...row, held: plan.held[slot] ?? [] }, { band: bands[slot], slot, plan }),
	);
	const sizing =
		plan.largest === undefined
			? undefined
			: { least: RADIUS.least, top: plan.top, largest: plan.largest };
	return { dots, bands, count: plan.count, sizing, lane: plan.lane };
}
