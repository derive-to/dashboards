import * as fc from "fast-check";
import {
	type Env,
	type Header,
	type Measure,
	type ScatterCorners,
	type ScatterOptions,
	type ScatterPoint,
	type Scene,
	scatterChart,
} from "../src/index";
import { envs, headers, measures, numbers, values } from "./arbitraries";
import { flat, stopsOf } from "./scene";

// The scatters the laws of fits, corners, pictures and panels run over: points that lie near a
// line of any slope or anywhere at all, some with a value missing or not finite, in a few groups
// or in none, each with its own key so its dot can be found; enough of them, at times, for a
// smooth fit in every group; pictures from addresses a chart may draw and from ones it may not;
// names for some corners, and one level, none or two on each axis. The laws read what they owe
// off these, never off the scene.

/** Groups with short names no other words hold, so a law can find each in a sentence. */
export const GROUPS = ["Basic", "Plus", "Team"] as const;

/** Corner names no other words hold, and none holds another. */
export const CORNER_NAMES = ["Stars", "Sleepers", "Laggards", "Hopefuls"] as const;

/** Addresses a picture may be drawn from, and some it never is. */
export const GOOD_PICTURES = [
	"https://example.com/a.png",
	"data:image/png;base64,iVBORw0KGgo=",
] as const;
export const BAD_PICTURES = [
	"http://example.com/a.png",
	"javascript:alert(1)",
	"/logos/a.png",
	" https://example.com/a.png",
	"HTTPS://example.com/a.png",
	"data:text/html,<b>x</b>",
] as const;

/** Whether an address is one a picture may be drawn from: the laws' own reading of the rule. */
export const goodAddress = (href: string) =>
	href.startsWith("https:") || href.startsWith("data:image/");

/** A point before its y is worked out: its x, how far it strays from the line, its group, its picture. */
const raw = fc.record(
	{
		x: values,
		stray: fc.double({ min: -1, max: 1, noNaN: true }),
		lost: fc.oneof({ weight: 12, arbitrary: fc.constant(false) }, fc.constant(true)),
		group: fc.constantFrom(...GROUPS),
		image: fc.constantFrom(...GOOD_PICTURES, ...BAD_PICTURES),
	},
	{ requiredKeys: ["x", "stray", "lost"] },
);

/** How the points lie: along a line of some slope, with some scatter about it, or anywhere. */
const lie = fc.record({
	slope: fc.oneof(fc.double({ min: -3, max: 3, noNaN: true }), fc.constant(0)),
	spread: fc.oneof(fc.integer({ min: 0, max: 4000 }), fc.constant(1e9)),
});

/** A count of points: a few, about the least a fit is drawn through, or plenty for smooth fits in every group. */
const counts = fc.oneof(
	{ weight: 3, arbitrary: fc.integer({ min: 0, max: 14 }) },
	{ weight: 2, arbitrary: fc.integer({ min: 40, max: 70 }) },
	{ weight: 2, arbitrary: fc.integer({ min: 150, max: 220 }) },
);

/** Points as a host sends them, each keyed by its place. */
export const pointsOf = (grouped: boolean): fc.Arbitrary<ScatterPoint[]> =>
	fc
		.tuple(counts, lie, fc.array(raw, { minLength: 220, maxLength: 220 }))
		.map(([count, { slope, spread }, all]) =>
			all.slice(0, count).map(({ x, stray, lost, group, image }, i): ScatterPoint => {
				const y = lost || x === null || !Number.isFinite(x) ? null : slope * x + spread * stray;
				return {
					key: `p${String(i)}`,
					label: `Point ${String(i)}`,
					x,
					y,
					...(grouped && group !== undefined ? { group } : {}),
					...(image === undefined ? {} : { image }),
				};
			}),
		);

/** A point that can be drawn, as the laws read it: both values finite numbers. */
export type Plain = { key: string; group: string | undefined; x: number; y: number };

const finite = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value);

/** The points that can be drawn, as the laws read them off the data given. */
export const plainOf = (points: readonly ScatterPoint[]): Plain[] =>
	points.flatMap((p) =>
		finite(p.x) && finite(p.y) ? [{ key: p.key ?? p.label, group: p.group, x: p.x, y: p.y }] : [],
	);

/** The largest size of some values: what each is divided by, so a tiny value does not square to nothing. */
const sizeOf = (list: readonly number[]) =>
	list.reduce((found, value) => Math.max(found, Math.abs(value)), 0);

/**
 * The laws' own correlation coefficient: nothing when either value does not vary. Each axis is
 * divided by its largest size first, which leaves r as it is.
 */
export function pearson(given: readonly { x: number; y: number }[]): number | undefined {
	const n = given.length;
	if (n < 2) return undefined;
	const across = sizeOf(given.map((p) => p.x));
	const up = sizeOf(given.map((p) => p.y));
	if (across === 0 || up === 0) return undefined;
	const points = given.map((p) => ({ x: p.x / across, y: p.y / up }));
	const mx = points.reduce((sum, p) => sum + p.x, 0) / n;
	const my = points.reduce((sum, p) => sum + p.y, 0) / n;
	let sxx = 0;
	let syy = 0;
	let sxy = 0;
	for (const p of points) {
		sxx += (p.x - mx) ** 2;
		syy += (p.y - my) ** 2;
		sxy += (p.x - mx) * (p.y - my);
	}
	const r = sxy / Math.sqrt(sxx * syy);
	return Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : undefined;
}

/** A chart's levels on one axis: none, one, or two. */
const levels = fc.oneof(
	fc.constant([]),
	fc.tuple(numbers).map(([value]) => [{ value, label: "Middle" }]),
	fc.tuple(numbers, numbers).map(([a, b]) => [
		{ value: a, label: "Low" },
		{ value: b, label: "High" },
	]),
);

/** Names for some of the four corners. */
const corners: fc.Arbitrary<ScatterCorners> = fc.record(
	{
		topLeft: fc.constant(CORNER_NAMES[0]),
		topRight: fc.constant(CORNER_NAMES[1]),
		bottomLeft: fc.constant(CORNER_NAMES[2]),
		bottomRight: fc.constant(CORNER_NAMES[3]),
	},
	{ requiredKeys: [] },
);

/** A scatter to draw: its points, its room, its header and measures, and what it is asked for. */
export type More = {
	points: ScatterPoint[];
	env: Env;
	options: ScatterOptions;
};

/** The options every generated scatter shares. */
const base = (header: Header, x: Measure, y: Measure): ScatterOptions => ({
	...header,
	x,
	y,
});

/** Scatters asked for a fit, or none, in groups or in none, sized at times. */
export const fitted: fc.Arbitrary<More> = fc
	.record({
		grouped: fc.boolean(),
		env: envs,
		header: headers,
		x: measures,
		y: measures,
		fit: fc.option(fc.constantFrom("line" as const, "smooth" as const), { nil: undefined }),
		sized: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, fc.constant(true)),
	})
	.chain((at) =>
		pointsOf(at.grouped).map(
			(points): More => ({
				points,
				env: at.env,
				options: {
					...base(at.header, at.x, at.y),
					...(at.fit === undefined ? {} : { fit: at.fit }),
					...(at.sized ? { size: at.y } : {}),
				},
			}),
		),
	);

/** Scatters with named corners and pictures, any levels on either axis, in groups at times. */
export const cornered: fc.Arbitrary<More> = fc
	.record({
		grouped: fc.boolean(),
		env: envs,
		header: headers,
		x: measures,
		y: measures,
		corners,
		xs: levels,
		ys: levels,
		sized: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, fc.constant(true)),
	})
	.chain((at) =>
		pointsOf(at.grouped).map(
			(points): More => ({
				points,
				env: at.env,
				options: {
					...base(at.header, at.x, at.y),
					corners: at.corners,
					references: { x: at.xs, y: at.ys },
					...(at.sized ? { size: at.y } : {}),
				},
			}),
		),
	);

/** Scatters in panels, a fit in them at times, levels and corners at times. */
export const panelled: fc.Arbitrary<More> = fc
	.record({
		env: envs,
		header: headers,
		x: measures,
		y: measures,
		fit: fc.option(fc.constantFrom("line" as const, "smooth" as const), { nil: undefined }),
		corners: fc.option(corners, { nil: undefined }),
		xs: levels,
		ys: levels,
	})
	.chain((at) =>
		pointsOf(true).map(
			(points): More => ({
				points,
				env: at.env,
				options: {
					...base(at.header, at.x, at.y),
					panels: true,
					...(at.fit === undefined ? {} : { fit: at.fit }),
					...(at.corners === undefined ? {} : { corners: at.corners }),
					references: { x: at.xs, y: at.ys },
				},
			}),
		),
	);

/** A generated scatter, drawn. */
export const drawMore = (more: More, env: Env = more.env): Scene =>
	scatterChart(more.points, more.options, env);

/** The same scatter with every value that is not finite taken out first. */
export const settledMore = (more: More): More => ({
	...more,
	points: more.points.map((p) => ({
		...p,
		x: finite(p.x) ? p.x : null,
		y: finite(p.y) ? p.y : null,
	})),
});

/** Where each dot is drawn, by its point's key: the place a pointer finds it at. */
export const dotPlaces = (scene: Scene): Map<string, { x: number; y: number }> =>
	new Map(stopsOf(scene).map((stop) => [stop.key, { x: stop.x, y: stop.y }]));

/** Every node of a scene, groups opened, in drawing order. */
export const nodesOf = (scene: Scene) => flat(scene.nodes);
