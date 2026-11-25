import { keyOf, type Measure, type Scene, type SwarmPoint, type Value } from "../src/index";
import { settled } from "./arbitraries";
import { reach } from "./drawn";
import { stopsOf } from "./scene";
import { offScale } from "./scene-data";
import { ticksAlong } from "./scene-ticks";

// What the laws of a swarm read of the points each dot stands for, from the scene alone: the
// count each dot holds (one, or a handful's, which its stop names in its title and marks by a
// span of values), the count the summary says each dot stands for, and the dots a scene owes
// when it takes a row's points in value order up to that many at a time, a handful closed early
// where the next point lies further across from its first than the least dot is wide. Worked
// out again here from the points given and where the axis puts a value, never from the kind's
// own rule of which points a dot holds.

type Point = SwarmPoint<Value>;

/** Each dot as its stop tells it: its key, its place across, its row, and how many points it holds. */
export function heldDots(scene: Scene) {
	return stopsOf(scene).map((stop) => {
		const handful = stop.items.some((item) => item.key === "range");
		return {
			key: stop.key,
			x: stop.x,
			row: stop.items.find((item) => item.key === "group")?.value ?? "",
			count: handful ? Number(/^\d+/u.exec(stop.title ?? "")?.[0] ?? "0") : 1,
			handful,
		};
	});
}

type HeldDot = ReturnType<typeof heldDots>[number];

/** How many points the summary says each dot stands for: one when it says none. */
function perDotSaid(summary: string): number {
	const said = /each dot stands for (?<count>\d+)/u.exec(summary);
	return Number(said?.groups?.count ?? "1");
}

/** The row a point lies in, as its dot's stop names it: its group, the words for none among groups, or none. */
function rowLabelOf(points: readonly Point[]): (p: Point) => string {
	const grouped = points.some(
		(p) => settled(p.value) !== null && p.group !== undefined && p.group !== "",
	);
	return (p) => (p.group !== undefined && p.group !== "" ? p.group : grouped ? "No group" : "");
}

/** The middle of some values in order: halfway from the lowest to the highest. */
function middleOf(values: readonly number[]): number {
	const low = values[0] ?? 0;
	const high = values.at(-1) ?? low;
	return low === high ? low : low / 2 + high / 2;
}

/** Where values sit across, and how far apart across a handful's points may lie: the least dot's width. */
export type Across = { x: (value: number) => number; width: number };

/**
 * A row's points not drawn alone, in value order, taken up to `count` at a time, a handful
 * closed early where the next lies further across from its first than `across.width`: each
 * handful's size and middle value.
 */
function handfulsOwed(points: readonly Point[], count: number, across: Across) {
	const values = points.flatMap((p) => settled(p.value) ?? []).toSorted((a, b) => a - b);
	const held: number[][] = [];
	for (const value of values) {
		const last = held.at(-1);
		const first = last?.[0];
		const far = first === undefined || across.x(value) - across.x(first) > across.width;
		if (last === undefined || last.length >= count || far) held.push([value]);
		else last.push(value);
	}
	return held.map((some) => ({ size: some.length, value: middleOf(some) }));
}

/** A row's handful dots across, paired in order with the handfuls its points owe, each keyed by its row and place. */
function handfulPairs(
	row: string,
	dots: readonly HeldDot[],
	owed: ReturnType<typeof handfulsOwed>,
) {
	const drawn = dots.toSorted((a, b) => a.x - b.x);
	const sizes = drawn.map((d) => d.count).join(",");
	const owedSizes = owed.map((h) => h.size).join(",");
	return {
		marks: drawn.map((d, i) => ({ key: `${row}#${String(i)}`, at: d.x })),
		data: owed.map((h, i) => ({ key: `${row}#${String(i)}`, value: h.value })),
		failures: sizes === owedSizes ? [] : [`${row}: handfuls of ${sizes}, owed ${owedSizes}`],
	};
}

/**
 * The dots not at the middle value of what they hold, on the one scale the axis numbers: a dot
 * of one point at its value, keyed as it; a handful at the middle of the points of its row not
 * drawn alone, taken in value order up to as many at a time as the summary says (`handfulsOwed`).
 * Points are owed by key, so every point given must have its own.
 */
export function offTheirMiddles(
	scene: Scene,
	points: readonly Point[],
	at: { owed: readonly Point[]; measure: Measure; across: Across },
): string[] {
	const count = perDotSaid(scene.summary);
	const held = heldDots(scene);
	const alone = new Set(held.filter((d) => !d.handful).map((d) => d.key));
	const rowOf = rowLabelOf(points);
	const rows = [...new Set(at.owed.map((p) => rowOf(p)))];
	const pairs = rows.map((row) =>
		handfulPairs(
			row,
			held.filter((d) => d.handful && d.row === row),
			handfulsOwed(
				at.owed.filter((p) => rowOf(p) === row && !alone.has(keyOf(p))),
				count,
				at.across,
			),
		),
	);
	const marks = [
		...held.filter((d) => !d.handful).map((d) => ({ key: d.key, at: d.x })),
		...pairs.flatMap((p) => p.marks),
	];
	const data = [
		...at.owed
			.filter((p) => alone.has(keyOf(p)))
			.map((p) => ({ key: keyOf(p), value: settled(p.value) ?? 0 })),
		...pairs.flatMap((p) => p.data),
	];
	const span = reach(
		at.owed.map((p) => p.value),
		{ zero: false, reads: at.measure },
	);
	return [
		...pairs.flatMap((p) => p.failures),
		...offScale(marks, data, { span, axis: { ticks: ticksAlong(scene, 0), reads: at.measure } }),
	];
}

/**
 * The points in focus folded into a handful while their row still draws points alone: those in
 * focus are folded only when even the points chosen to stand alone do not fit by themselves,
 * and then nothing in their row stands alone but a last handful's one point.
 */
export function focusFolded(
	scene: Scene,
	focus: readonly string[],
	points: readonly Point[],
): string[] {
	const held = heldDots(scene);
	const alone = new Set(held.filter((d) => !d.handful).map((d) => d.key));
	const rowOf = rowLabelOf(points);
	const drawn = new Set(held.map((d) => d.row));
	return points
		.filter((p) => focus.includes(keyOf(p)) && settled(p.value) !== null && drawn.has(rowOf(p)))
		.filter((p) => !alone.has(keyOf(p)))
		.filter((p) => held.filter((d) => !d.handful && d.row === rowOf(p)).length > 1)
		.map((p) => `${keyOf(p)} is folded`);
}
