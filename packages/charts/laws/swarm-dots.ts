import { textOrder } from "../src/data/rows";
import { firstFew } from "../src/describe";
import {
	ENGLISH,
	type Env,
	keyOf,
	OTHER,
	type Scene,
	SURFACE,
	type SwarmPoint,
	type Value,
} from "../src/index";
import { ROOMY, settled } from "./arbitraries";
import { owed } from "./drawn";
import { leftKeys, of, outsideOf, stopsOf } from "./scene";
import { palette } from "./scene-reads";
import { heldDots } from "./swarm-held";

// What the laws of a swarm read off a scene, worked out from the scene and the points alone:
// the dots it owes and those it drew, how many points they hold, which dots touch, which row
// each lies in, and the colour each owes. A dot is read with the stop at its place, which says its
// row; the points owed are read from the points given and the rows the scene names as left out.

type Point = SwarmPoint<Value>;

/** The scene's dots. */
export const dots = (scene: Scene) => of(scene, "dot", "circle");

/** The least radius of a sized dot, as the laws state it. */
export const LEAST = 2.5;

/**
 * Each filled dot of a point whose size is known, with that size, when the swarm says its dots
 * are sized: what the law of a dot's area reads (`areasOff`).
 */
export function sizedDots(scene: Scene, sizes: ReadonlyMap<string, number>) {
	if (!scene.summary.includes("sized by")) return [];
	return dots(scene).flatMap((dot) => {
		const size = sizes.get(dot.key ?? "");
		return size === undefined || dot.fill === SURFACE ? [] : [{ size, r: dot.r }];
	});
}

type Dot = ReturnType<typeof dots>[number];

/** The points that can be drawn: their value a number. */
export const plottable = (points: readonly Point[]) =>
	points.filter((p) => settled(p.value) !== null);

/** The row a point lies in, by its key: its group's name, or none for no group or an empty one. */
const rowOf = (p: Point) => (p.group === undefined || p.group === "" ? "" : p.group);

/** The plottable points in rows the scene says it had no room for. */
function inRowsLeft(scene: Scene, points: readonly Point[]): Point[] {
	const left = leftKeys(scene);
	return plottable(points).filter((p) => left.includes(rowOf(p)));
}

/** The points a scene owes a dot: every plottable one, but for rows it names as left out; none when it is its header alone. */
export const dotsOwed = (scene: Scene, points: readonly Point[]): readonly Point[] => {
	const left = new Set(inRowsLeft(scene, points));
	return owed(
		scene,
		plottable(points).filter((p) => !left.has(p)),
	);
};

/** Every two dots that touch more than float error: a dot clears every other, in any crowd. */
export function touching(scene: Scene): string[] {
	const all = dots(scene);
	return all.flatMap((a, i) =>
		all
			.slice(i + 1)
			.filter((b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < a.r + b.r - 1e-6)
			.map((b) => `${String(a.key)} / ${String(b.key)}`),
	);
}

/** How far a dot's stroke reaches past its radius, read from the stroke itself. */
const strokeOf = (d: Dot) => (d.strokeWidth ?? 0) / 2;

/** Every dot whose stroke reaches outside the plot. */
export function outsidePlot(scene: Scene): string[] {
	return dots(scene).flatMap((d) => {
		const r = d.r + strokeOf(d);
		const box = { left: d.cx - r, right: d.cx + r, top: d.cy - r, bottom: d.cy + r };
		return outsideOf(box, scene.plot, 0.5) ? [String(d.key)] : [];
	});
}

/** Each row's height, top to bottom of its dots' reach, by the row the stop at each dot names. */
function rowSpans(scene: Scene): Map<string, { top: number; bottom: number }> {
	const spans = new Map<string, { top: number; bottom: number }>();
	for (const stop of stopsOf(scene)) {
		const row = stop.items.find((item) => item.key === "group")?.value ?? "";
		const r = (stop.items[0]?.r ?? 0) + 1;
		const span = spans.get(row) ?? { top: stop.y - r, bottom: stop.y + r };
		spans.set(row, {
			top: Math.min(span.top, stop.y - r),
			bottom: Math.max(span.bottom, stop.y + r),
		});
	}
	return spans;
}

/** Every two rows whose dots reach into each other's height: a dot outside its own row. */
export function rowsCrossed(scene: Scene): string[] {
	const spans = [...rowSpans(scene).entries()];
	return spans.flatMap(([a, one], i) =>
		spans
			.slice(i + 1)
			.filter(([, two]) => one.top < two.bottom - 1e-6 && two.top < one.bottom - 1e-6)
			.map(([b]) => `${a} / ${b}`),
	);
}

/**
 * Every point given that is in no dot's count and has a value, or lies in no row it names as
 * left out: a scene's dots hold one point each, or a handful each, the count its stop names. A
 * stop for every dot. With no room it draws none. What it says of a point with no value is
 * `unvaluedAstray`'s.
 */
export function uncounted(
	scene: Scene,
	points: readonly Point[],
	env: Pick<Env, "width" | "height">,
): string[] {
	const held = heldDots(scene);
	if (held.length !== dots(scene).length)
		return [`${String(dots(scene).length)} dots, ${String(held.length)} stops`];
	const drawn = held.reduce((sum, one) => sum + one.count, 0);
	const missing = points.length - plottable(points).length;
	const accounted = drawn + missing + inRowsLeft(scene, points).length;
	const none = drawn === 0 && !(env.width >= ROOMY && env.height >= ROOMY);
	return accounted === points.length || none
		? []
		: [`${String(drawn)} held, ${String(missing)} missing for ${String(points.length)} points`];
}

/** The points given with no value, by key and name, in the order of their keys. */
const unvalued = (points: readonly Point[]) =>
	points
		.filter((p) => settled(p.value) === null)
		.map((p) => ({ key: keyOf(p), label: p.label }))
		.toSorted((a, b) => textOrder(a.key, b.key) || textOrder(a.label, b.label));

/**
 * Every way a swarm does not name its points with no value as every kind names what it does not
 * draw: the summary names the first few in the order of their keys and counts the rest, in the
 * one counted list (`firstFew`), and says nothing of a point with no value when there is none;
 * drawn, each is a row of the reader's table after the dots, that says it has no value.
 */
export function unvaluedAstray(scene: Scene, points: readonly Point[]): string[] {
	const missing = unvalued(points);
	const sentence = `No value: ${firstFew(missing, (p) => p.label)}`;
	const said =
		missing.length === 0
			? !/(?:^|\. )No value: /u.test(scene.summary)
			: scene.summary.includes(sentence);
	const rows = new Map((scene.hover?.unseen ?? []).map((row) => [row.key, row]));
	const listed = (key: string) =>
		rows.get(key)?.items.some((item) => item.value === ENGLISH.unvalued) === true;
	const unlisted = scene.hover === undefined ? [] : missing.filter((p) => !listed(p.key));
	return [
		...(said ? [] : [`says no "${sentence}"`]),
		...unlisted.map((p) => `no row for ${p.key}`),
	];
}

/**
 * Every dot in a colour its point does not owe: out of focus, the quiet grey; in one colour, the
 * chart's own palette place; with a colour per row, one colour for all the dots of a row in focus.
 */
export function paintsAstray(
	scene: Scene,
	at: { focus: readonly string[]; slot: number; byRow: boolean },
): string[] {
	const focus = new Set(at.focus);
	const rowAt = (d: Dot) =>
		stopsOf(scene)
			.find((s) => s.x === d.cx && s.y === d.cy)
			?.items.find((i) => i.key === "group")?.value;
	const rows = new Map<string, string>();
	// The colour a dot owes: grey out of focus; else its row's first colour, or the chart's own.
	const owing = (d: Dot, paint: string | undefined) => {
		const row = rowAt(d);
		if (focus.size > 0 && !focus.has(d.key ?? "")) return OTHER;
		if (row === undefined || !at.byRow) return palette(at.slot);
		const shared = rows.get(row) ?? paint ?? "";
		rows.set(row, shared);
		return shared;
	};
	return dots(scene).flatMap((d) => {
		const paint = d.fill === SURFACE ? d.stroke : d.fill;
		const owedPaint = owing(d, paint);
		return paint === owedPaint ? [] : [`${String(d.key)} is ${String(paint)}, not ${owedPaint}`];
	});
}

/** The names beside dots (a row's name stands alone, with no halo) not asked for: in focus, or any when the ends are named. */
export function namesUnasked(
	scene: Scene,
	at: { focus: readonly string[]; ends: boolean },
): string[] {
	const focus = new Set(at.focus);
	return of(scene, "name", "text")
		.filter((name) => name.halo === true)
		.filter((name) => !at.ends && !focus.has(name.key ?? ""))
		.map((name) => name.text);
}

/**
 * Every ring (a hollow dot, one that holds fewer points) that reaches further than a full dot's
 * colour, in a swarm whose dots show no size, where every dot has one radius: the mark of fewer
 * points never looks larger than the mark of more. A full dot's colour ends inside its surface
 * ring; a ring's at the outside of its own stroke.
 */
export function ringsWider(scene: Scene): string[] {
	if (scene.summary.includes("sized by")) return [];
	const all = dots(scene);
	const full = all.filter((d) => d.fill !== SURFACE).map((d) => d.r - strokeOf(d));
	const most = Math.max(0, ...full);
	return all
		.filter((d) => d.fill === SURFACE && full.length > 0)
		.filter((d) => d.r + strokeOf(d) > most + 1e-6)
		.map(
			(d) => `${String(d.key)} reaches ${String(d.r + strokeOf(d))}, a full dot ${String(most)}`,
		);
}
