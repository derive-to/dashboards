import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { INK, type PathNode, pairKey, type Scene } from "../src/index";
import {
	dotPlaces,
	drawMore,
	fitted,
	type More,
	type Plain,
	pearson,
	plainOf,
	settledMore,
} from "./scatter-more-cases";
import { of, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * A scatter asked for a fit keeps every law of a chart, and these of its own, for any points
 * (`scatter-more-cases.ts`): a straight fit passes through the point of its points' two means;
 * the r written under the chart matches the points drawn, as does the count; a fit runs from
 * its least point's x to its most and no further; a fit is drawn only through at least its
 * least count of points (ten for a line, fifty for a smooth fit); a fit wears its points'
 * colour, or ink through every point; and the sentence that says the two measures move
 * together is written only when that many points carry a link that strong, and says the link
 * differs by group exactly where a named group's own points carry one the other way.
 */

/** The fewest points each kind of fit is drawn through: the laws' own. */
const LEAST = { line: 10, smooth: 50 } as const;

/** How far a drawn path may stand from where it is owed: its numbers are written to a tenth of a pixel. */
const PATH = 0.2;

/** A path's places, in order, read off its moves and lines. */
const placesOf = (d: string) =>
	[...d.matchAll(/[ML](-?[\d.e+-]+),(-?[\d.e+-]+)/gu)].map((m) => ({
		x: Number(m[1]),
		y: Number(m[2]),
	}));

/** Every fit drawn: its path's places and its colour, by its key. */
const fitsIn = (scene: Scene) =>
	of(scene, "line", "path").flatMap((node: PathNode) =>
		node.key === undefined
			? []
			: [{ key: node.key, places: placesOf(node.d), stroke: node.stroke }],
	);

/** The keys of the three kinds of set a fit runs through, as the scene names them. */
const EVERY = pairKey("fit", pairKey("", "all"));
const NONE = pairKey("fit", pairKey("", "none"));

/** The points a fit runs through, by its key; none for a key no set has. */
function ownOf(key: string, plain: readonly Plain[]): Plain[] | undefined {
	if (key === EVERY) return [...plain];
	if (key === NONE) return plain.filter((p) => p.group === undefined);
	const group = plain.find((p) => pairKey("fit", p.group ?? "") === key)?.group;
	return group === undefined ? undefined : plain.filter((p) => p.group === group);
}

/** Each fit drawn, with its points and where their dots are drawn. */
function drawnFits(more: More) {
	const scene = drawMore(more);
	const plain = plainOf(more.points);
	const places = dotPlaces(scene);
	return fitsIn(scene).map((fit) => {
		const own = ownOf(fit.key, plain) ?? [];
		const dots = own.flatMap((p) => places.get(p.key) ?? []);
		return { ...fit, own, dots };
	});
}

/** How far a point stands from the straight line through two others. */
function offLine(
	point: { x: number; y: number },
	a: { x: number; y: number },
	b: { x: number; y: number },
) {
	const length = Math.hypot(b.x - a.x, b.y - a.y);
	if (length === 0) return Math.hypot(point.x - a.x, point.y - a.y);
	return Math.abs((b.x - a.x) * (a.y - point.y) - (a.x - point.x) * (b.y - a.y)) / length;
}

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** An r as the words write it, read back: a true minus or a plain one. */
const rRead = (text: string) => Number(text.replace("−", "-"));

/** Whether so many points carry a link of this strength, by Fisher's z, and how near the bar it stands. */
const zOf = (r: number, n: number) => Math.abs(Math.atanh(r)) * Math.sqrt(n - 3);
const BAR = 1.96;
/** How far an r as written may be from the points' own: it is written to two places. */
const R_SLACK = 0.0051;

/** The straight fits that miss the point of their own points' two means, by key, with how far. */
function offMeans(more: More): string[] {
	if (more.options.fit !== "line") return [];
	return drawnFits(more).flatMap((fit) => {
		const [a, b, ...rest] = fit.places;
		if (a === undefined || b === undefined || rest.length > 0) return [`${fit.key}: not two ends`];
		const middle = { x: mean(fit.dots.map((d) => d.x)), y: mean(fit.dots.map((d) => d.y)) };
		const off = offLine(middle, a, b);
		return off <= PATH ? [] : [`${fit.key}: ${String(off)} off`];
	});
}

/** The fits that start or end anywhere but their own least and most x, or run past either. */
function pastPoints(more: More): string[] {
	return drawnFits(more).flatMap((fit) => {
		const xs = fit.dots.map((d) => d.x);
		const [low, high] = [Math.min(...xs), Math.max(...xs)];
		const along = fit.places.map((p) => p.x);
		const ends = [along[0] ?? Number.NaN, along.at(-1) ?? Number.NaN];
		const astray =
			Math.abs((ends[0] ?? 0) - low) > PATH ||
			Math.abs((ends[1] ?? 0) - high) > PATH ||
			along.some((x) => x < low - PATH || x > high + PATH);
		return astray ? [`${fit.key}: ${String(along)} over ${String(low)} to ${String(high)}`] : [];
	});
}

/** A fit drawn where none was asked, or through fewer points than its least, or one of whose points has no dot. */
function tooFew(more: More): string[] {
	const { fit: kind } = more.options;
	return drawnFits(more).flatMap((fit) => {
		if (kind === undefined) return [`${fit.key}: none asked`];
		if (fit.own.length < LEAST[kind]) return [`${fit.key}: ${String(fit.own.length)} points`];
		return fit.dots.length === fit.own.length ? [] : [`${fit.key}: a point with no dot`];
	});
}

/** The fits not in ink through every point, or not in their own dots' one colour. */
function offColour(more: More): string[] {
	const scene = drawMore(more);
	const colours = new Map(stopsOf(scene).map((stop) => [stop.key, stop.items[0]?.color]));
	return drawnFits(more).flatMap((fit) => {
		const owed = fit.key === EVERY ? [INK] : [...new Set(fit.own.map((p) => colours.get(p.key)))];
		return owed.length === 1 && owed[0] === fit.stroke ? [] : [`${fit.key}: ${String(fit.stroke)}`];
	});
}

/** How far an r as written is from the points' own, or whether one is written for points that have none. */
function rOff(written: string | undefined, points: readonly Plain[]): string[] {
	const r = pearson(points);
	if (written === undefined) return r === undefined ? [] : [`no r written for ${String(r)}`];
	const off = Math.abs(rRead(written) - (r ?? Number.NaN));
	return off <= R_SLACK ? [] : [`r ${written} for ${String(r)}`];
}

/** What the words under the chart say wrong of a line through every point, or of each group's. */
function wrongR(more: More): string[] {
	const footnote = drawMore(more).footnote ?? "";
	const plain = plainOf(more.points);
	const one = /Line fitted to ([\d,]+) points(?: \(r = (\S+)\))?/u.exec(footnote);
	const count = one === null ? plain.length : Number((one[1] ?? "").replaceAll(",", ""));
	const many = /Lines fitted: (.*?)(?: · |$)/u.exec(footnote)?.[1] ?? "";
	const named = [...many.matchAll(/(Basic|Plus|Team|No group) \(r = (\S+?)\)/gu)];
	return [
		...(count === plain.length ? [] : [`${String(count)} points of ${String(plain.length)}`]),
		...(one === null ? [] : rOff(one[2], plain)),
		// The points in no group are named so under the chart.
		...named.flatMap(([, name, r]) =>
			rOff(
				r,
				plain.filter((p) => p.group === (name === "No group" ? undefined : name)),
			),
		),
	];
}

/** How far from none a link stands for so many points, by Fisher's z; none under eight points. */
const zFor = (r: number | undefined, n: number) => (r === undefined || n < 8 ? 0 : zOf(r, n));

/** Each named group's own points, where the points are in two named groups or more; else none. */
function groupsOf(plain: readonly Plain[]): Plain[][] {
	const names = [...new Set(plain.flatMap((p) => (p.group === undefined ? [] : [p.group])))];
	return names.length < 2 ? [] : names.map((name) => plain.filter((p) => p.group === name));
}

/**
 * Whether a group's own points carry a link against the one all the points carry (of sign
 * `sign`): past the bar on their own, the other way. Undecided (none) where a group stands
 * within a hair of the bar, where rounding decides.
 */
function againstOf(plain: readonly Plain[], sign: number): boolean | undefined {
	const zs = groupsOf(plain).map((own) => {
		const r = pearson(own);
		return { z: zFor(r, own.length), against: Math.sign(r ?? 0) === -sign };
	});
	if (zs.some(({ z }) => Math.abs(z - BAR) < 1e-6)) return undefined;
	return zs.some(({ z, against }) => against && z > BAR);
}

/**
 * What the summary says wrong of a link it says: that it differs by group where no group's own
 * runs against it, or the other way round; and of one it says whole, the wrong way.
 */
function linkSaidAstray(summary: string, plain: readonly Plain[], r: number): string[] {
	const owed = againstOf(plain, Math.sign(r));
	const differs = summary.includes("differs by group");
	if (owed !== undefined && differs !== owed)
		return [`said it differs by group: ${String(differs)}`];
	return !differs && summary.includes("tends to rise") !== r > 0 ? ["the wrong way"] : [];
}

/** What the summary says wrong of the link: said or not past the bar for the count, or the wrong way. */
function linkAstray(more: More): string[] {
	const { summary } = drawMore(more);
	const plain = plainOf(more.points);
	const n = plain.length;
	const r = pearson(plain);
	const said = summary.includes("tends to") || summary.includes("differs by group");
	const none = summary.includes("No clear link");
	if (n < 2) return said || none ? ["a link said of fewer than two points"] : [];
	if (said === none) return ["both or neither said"];
	const z = zFor(r, n);
	// Within a hair of the bar, rounding decides: the law holds either way there.
	if (Math.abs(z - BAR) < 1e-6) return [];
	if (said !== z > BAR) return [`said ${String(said)} at z ${String(z)}, ${String(n)} points`];
	return said ? linkSaidAstray(summary, plain, r ?? 0) : [];
}

describe("a scatter with a fit", () => {
	sceneLaws(
		fitted.map(
			(more): Drawn => ({
				env: more.env,
				draw: () => drawMore(more),
				settled: () => drawMore(settledMore(more)),
				some: plainOf(more.points).length > 0,
				valuesUnder: true,
			}),
		),
	);

	it("draws a straight fit through the point of its points' two means", () => {
		fc.assert(
			fc.property(fitted, (more) => {
				expect(offMeans(more)).toEqual([]);
			}),
		);
	});

	it("runs a fit from its least point's x to its most, and no further", () => {
		fc.assert(
			fc.property(fitted, (more) => {
				expect(pastPoints(more)).toEqual([]);
			}),
		);
	});

	it("draws a fit only through its least count of points, each of them drawn", () => {
		fc.assert(
			fc.property(fitted, (more) => {
				expect(tooFew(more)).toEqual([]);
			}),
		);
	});

	it("draws a fit through every point in ink, and a group's fit in its dots' colour", () => {
		fc.assert(
			fc.property(fitted, (more) => {
				expect(offColour(more)).toEqual([]);
			}),
		);
	});

	it("writes under the chart the count and the r of the points a line was fitted to", () => {
		fc.assert(
			fc.property(fitted, (more) => {
				expect(wrongR(more)).toEqual([]);
			}),
		);
	});

	it("says the two measures move together only when that many points carry a link that strong", () => {
		fc.assert(
			fc.property(fitted, (more) => {
				expect(linkAstray(more)).toEqual([]);
			}),
		);
	});
});
