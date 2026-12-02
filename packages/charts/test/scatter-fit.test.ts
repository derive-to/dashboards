import { describe, expect, it } from "vitest";
import { runsOf } from "../laws/scene-data";
import {
	ChartInputError,
	ENGLISH,
	INK,
	measure,
	type ScatterPoint,
	type Scene,
	SURFACE,
	scatterChart,
	type Value,
} from "../src/index";
import { env, first, of, sized } from "./helpers";

// One case for each rule of a scatter's fit that a law over all data cannot say: when a line or
// a smooth fit is drawn and through which points, in which colour, what is written under the
// chart, and when the summary says the two measures are linked.

const seats = measure("Seats", { whole: true });
const revenue = measure("Revenue", { currency: "USD" });
const plain = { x: seats, y: revenue };

/** How points on a line run: their slope, where x starts, their group and the prefix of their names. */
type Run = { slope: number; from?: number; group?: string; name?: string };

/** Points that rise two for each step across. */
const RISING: Run = { slope: 2 };

/** Points on a straight line, rising or falling, named with a prefix. */
const onLine = (length: number, how: Run = RISING): ScatterPoint<Value>[] =>
	Array.from({ length }, (_v, i) => ({
		label: `${how.name ?? "P"}${String(i)}`,
		x: (how.from ?? 0) + i,
		y: 100 + how.slope * i,
		...(how.group === undefined ? {} : { group: how.group }),
	}));

/** Ten points that wobble about a rising line: r is 77.5 / 82.5, written 0.94. */
const WOBBLY: ScatterPoint<Value>[] = [2, 1, 4, 3, 6, 5, 8, 7, 10, 9].map((y, i) => ({
	label: `W${String(i)}`,
	x: i + 1,
	y,
}));

/**
 * Points whose correlation is exactly `r`: x in even steps about its middle, and y made of x and
 * of a curve that is level with x (x squared about its mean), each scaled to one length.
 */
function correlated(count: number, r: number): ScatterPoint<Value>[] {
	const middle = (count - 1) / 2;
	const u = Array.from({ length: count }, (_v, i) => i - middle);
	const mean = u.reduce((sum, v) => sum + v * v, 0) / count;
	const v = u.map((one) => one * one - mean);
	const length = (list: readonly number[]) => Math.sqrt(list.reduce((sum, a) => sum + a * a, 0));
	return u.map((one, i) => ({
		label: `C${String(i)}`,
		x: one,
		y: 1000 * ((r * one) / length(u) + (Math.sqrt(1 - r * r) * (v[i] ?? 0)) / length(v)),
	}));
}

/** The fits a scene draws: its lines, the surface under each aside. */
const fits = (scene: Scene) => of(scene, "line", "path").filter((p) => p.stroke !== SURFACE);

/** The places a path runs through. */
const through = (d: string) => runsOf(d).flatMap((run) => run.every);

/** How far up the picture a path climbs from one of its places to another: up is a smaller y. */
const riseOf = (places: readonly { y: number }[], [from, to]: readonly [number, number]) =>
	(places[from]?.y ?? 0) - (places[to]?.y ?? 0);

/** The words of a host that writes the line under the chart in its own language. */
const GERMAN = {
	...ENGLISH,
	scatter: {
		...ENGLISH.scatter,
		relationship: (x: string, y: string) => `${y} steigt mit ${x}`,
		line: (count: number, r?: string) => `Gerade durch ${String(count)} Punkte (r = ${r ?? ""})`,
	},
};

const dotAt = (scene: Scene, key: string) =>
	first(of(scene, "dot", "circle").filter((d) => d.key === key));

describe("a scatter's fit", () => {
	it("draws no fit unless asked", () => {
		const scene = scatterChart(onLine(12), plain, env);
		expect(fits(scene)).toEqual([]);
		expect(scene.footnote).toBeUndefined();
	});

	it("draws one straight line in ink through points in no groups, from its first point to its last", () => {
		const scene = scatterChart(onLine(12), { ...plain, fit: "line" }, env);
		expect(fits(scene)).toHaveLength(1);
		const line = first(fits(scene));
		expect(line.stroke).toBe(INK);
		const ends = through(line.d);
		const [from, to] = [dotAt(scene, "P0"), dotAt(scene, "P11")];
		expect(ends).toHaveLength(2);
		expect(ends[0]?.x).toBeCloseTo(from.cx, 0);
		expect(ends[0]?.y).toBeCloseTo(from.cy, 0);
		expect(ends[1]?.x).toBeCloseTo(to.cx, 0);
		expect(ends[1]?.y).toBeCloseTo(to.cy, 0);
	});

	it.each([
		[
			"a rising line",
			WOBBLY,
			"Revenue tends to rise with Seats. Line fitted to 10 points (r = 0.94)",
		],
		[
			"a falling line, with a true minus",
			WOBBLY.map((p) => ({ ...p, y: 11 - Number(p.y) })),
			"Revenue tends to fall as Seats rises. Line fitted to 10 points (r = −0.94)",
		],
		[
			"a level line, which has no r",
			onLine(12, { slope: 0 }),
			"No clear link between Seats and Revenue in these 12 points. Line fitted to 12 points",
		],
	])("writes under the chart what it fitted: %s", (_name, points, said) => {
		expect(scatterChart(points, { ...plain, fit: "line" }, env).footnote).toBe(said);
	});

	it.each([
		["line", 9, "No line fitted: fewer than 10 points"],
		["smooth", 49, "No smooth fit: fewer than 50 points"],
	] as const)("draws no %s through %i points, and says why", (fit, count, why) => {
		const scene = scatterChart(onLine(count), { ...plain, fit }, env);
		expect(fits(scene)).toEqual([]);
		expect(scene.footnote).toBe(why);
	});

	it("draws no line through points that share one x, and says why", () => {
		const points = onLine(12).map((p) => ({ ...p, x: 4 }));
		const scene = scatterChart(points, { ...plain, fit: "line" }, env);
		expect(fits(scene)).toEqual([]);
		expect(scene.footnote).toBe("No line fitted: every point has the same Seats");
	});

	it.each([
		[50, "Revenue tends to rise with Seats. Smooth fit through 50 points"],
		[2140, "Revenue tends to rise with Seats. Smooth fit through 2,140 points"],
	])("draws a smooth fit through %i points and writes no r", (count, said) => {
		const scene = scatterChart(onLine(count), { ...plain, fit: "smooth" }, env);
		expect(fits(scene)).toHaveLength(1);
		expect(scene.footnote).toBe(said);
	});

	it("fits a smooth curve as a line at each place: on a straight line it reaches both ends, where an average would level off", () => {
		const scene = scatterChart(onLine(60, { slope: 5 }), { ...plain, fit: "smooth" }, env);
		const places = through(first(fits(scene)).d);
		const [from, to] = [dotAt(scene, "P0"), dotAt(scene, "P59")];
		expect(places.length).toBeGreaterThan(2);
		expect(places[0]?.y).toBeCloseTo(from.cy, 0);
		expect(places.at(-1)?.y).toBeCloseTo(to.cy, 0);
	});

	it("bends a smooth fit where the points bend", () => {
		const bent = Array.from({ length: 80 }, (_v, i) => ({
			label: `B${String(i)}`,
			x: i,
			y: Math.min(i * 10, 400),
		}));
		const scene = scatterChart(bent, { ...plain, fit: "smooth" }, env);
		const places = through(first(fits(scene)).d);
		const last = places.length - 1;
		const tenth = Math.round(last / 10);
		// Up the picture is a smaller y: the first tenth rises far more than the last.
		expect(riseOf(places, [0, tenth])).toBeGreaterThan(4 * riseOf(places, [last - tenth, last]));
	});

	it("fits each group in its own colour across its own points, and draws no line through them all", () => {
		const points = [
			...onLine(12, { slope: 3, group: "Team", name: "T" }),
			...onLine(12, { slope: -2, from: 20, group: "Starter", name: "S" }),
		];
		const scene = scatterChart(points, { ...plain, fit: "line" }, env);
		const drawn = fits(scene);
		expect(drawn.map((line) => line.stroke)).toEqual([
			dotAt(scene, "T0").fill,
			dotAt(scene, "S0").fill,
		]);
		const [team, starter] = drawn.map((line) => through(line.d).map((p) => p.x));
		expect(team?.[1]).toBeCloseTo(dotAt(scene, "T11").cx, 0);
		expect(starter?.[0]).toBeCloseTo(dotAt(scene, "S0").cx, 0);
		expect(scene.footnote).toMatch(/Team.+rise/u);
		expect(scene.footnote).toMatch(/Starter.+fall/u);
		expect(scene.footnote).toContain("Lines fitted: Team (r = 1.00), Starter (r = −1.00)");
	});

	it("draws no fit for a group under the least count, and says which and why", () => {
		const points = [
			...onLine(12, { slope: 3, group: "Team", name: "T" }),
			...onLine(6, { slope: 1, group: "Trial", name: "R" }),
			...onLine(4, { slope: 1, group: "Legacy", name: "L" }),
		];
		const scene = scatterChart(points, { ...plain, fit: "line" }, env);
		expect(fits(scene)).toHaveLength(1);
		expect(scene.footnote).toContain(
			"Lines fitted: Team (r = 1.00) · No line for Trial, Legacy: fewer than 10 points",
		);
	});

	it("fits the points of no group, among groups, in their own grey", () => {
		const points = [
			...onLine(12, { slope: 3, group: "Team", name: "T" }),
			...onLine(12, { slope: 1, group: "Starter", name: "S" }),
			...onLine(12, { slope: 2, name: "N" }),
		];
		const scene = scatterChart(points, { ...plain, fit: "line" }, env);
		expect(fits(scene).map((line) => line.stroke)).toEqual([
			dotAt(scene, "T0").fill,
			dotAt(scene, "S0").fill,
			"--dd-other",
		]);
		expect(scene.footnote).toContain("No group (r = 1.00)");
	});

	it("leaves a point with a missing value out of the fit", () => {
		const points = [
			...onLine(10),
			{ label: "Gone", x: 40, y: null },
			{ label: "Lost", x: null, y: 9 },
		];
		const scene = scatterChart(points, { ...plain, fit: "line" }, env);
		expect(scene.footnote).toBe(
			"Revenue tends to rise with Seats. Line fitted to 10 points (r = 1.00)",
		);
		expect(scene.summary).toContain("No value: 2 points.");
	});

	it("draws the whole of a fit inside the plot, the axis reaching where the line ends", () => {
		// One point far to the right and level with the rest pulls the line's end over the dots' top.
		const points = [
			{ label: "Low", x: 0, y: 0 },
			...Array.from({ length: 9 }, (_v, i) => ({ label: `H${String(i)}`, x: i + 1, y: 10 })),
			{ label: "Far", x: 30, y: 10 },
		];
		const scene = scatterChart(points, { ...plain, fit: "line" }, sized(420, 300));
		const { plot } = scene;
		const ys = through(first(fits(scene)).d).map((p) => p.y);
		expect(Math.min(...ys)).toBeGreaterThanOrEqual(plot.y);
		expect(Math.max(...ys)).toBeLessThanOrEqual(plot.y + plot.height);
		expect(Math.min(...ys)).toBeLessThan(dotAt(scene, "Far").cy);
	});

	it("writes its words in the host's own", () => {
		const scene = scatterChart(WOBBLY, { ...plain, fit: "line" }, { ...env, words: GERMAN });
		expect(scene.footnote).toBe("Revenue steigt mit Seats. Gerade durch 10 Punkte (r = 0.94)");
	});

	it("refuses a fit it does not know, at its path", () => {
		const draw = () => scatterChart(WOBBLY, { ...plain, fit: "curve" } as never, env);
		expect(draw).toThrow(ChartInputError);
		expect(draw).toThrow(expect.objectContaining({ field: "fit" }));
	});
});

describe("a scatter's link sentence", () => {
	it.each([
		[
			"eight points just under what eight carry",
			8,
			0.69,
			"No clear link between Seats and Revenue in these 8 points.",
		],
		["eight points just over it", 8, 0.72, "Revenue tends to rise with Seats."],
		[
			"twenty points just under what twenty carry",
			20,
			0.43,
			"No clear link between Seats and Revenue in these 20 points.",
		],
		["twenty points just over it", 20, 0.46, "Revenue tends to rise with Seats."],
		[
			"a hundred points just under what a hundred carry",
			100,
			0.19,
			"No clear link between Seats and Revenue in these 100 points.",
		],
		["a hundred points just over it", 100, 0.21, "Revenue tends to rise with Seats."],
		["a fall", 20, -0.46, "Revenue tends to fall as Seats rises."],
		[
			"seven points, however strong",
			7,
			0.99,
			"No clear link between Seats and Revenue in these 7 points.",
		],
		[
			"five points, which once sufficed",
			5,
			0.99,
			"No clear link between Seats and Revenue in these 5 points.",
		],
	])("says of %s: %s", (_name, count, r, said) => {
		expect(scatterChart(correlated(count, r), plain, env).summary).toBe(
			`Scatter of Revenue against Seats, ${String(count)} points. ${said}`,
		);
	});

	it("says the same with a fit as without", () => {
		const points = correlated(20, 0.43);
		expect(scatterChart(points, { ...plain, fit: "line" }, env).summary).toBe(
			scatterChart(points, plain, env).summary,
		);
	});

	it.each([
		["no point", 0],
		["one point", 1],
	])("says nothing of a link between %s", (_name, count) => {
		expect(scatterChart(onLine(count), plain, env).summary).not.toMatch(/link|tends/u);
	});

	it("says no clear link of points that do not vary on an axis", () => {
		const flat = onLine(12, { slope: 0 });
		expect(scatterChart(flat, plain, env).summary).toContain(
			"No clear link between Seats and Revenue in these 12 points.",
		);
	});

	// Two groups that each fall, one placed up and to the right of the other: all twenty points
	// together rise, against both groups' own.
	const against = [
		...onLine(10, { slope: -1, group: "North", name: "N" }),
		...onLine(10, { slope: -1, from: 30, group: "South", name: "S" }).map((p) => ({
			...p,
			y: Number(p.y) + 100,
		})),
	];

	it("says the link differs by group when a group's own runs against all points'", () => {
		expect(scatterChart(against, plain, env).summary).toBe(
			"Scatter of Revenue against Seats, 20 points, 2 groups. The link between Seats and Revenue differs by group.",
		);
	});

	it.each([
		[7, "tends to rise"],
		[8, "differs by group"],
	] as const)("checks the opposite trend among %i unnamed points", (count, caption) => {
		const points = [
			...onLine(count, { slope: -1 }),
			...onLine(10, { slope: 2, from: 30, group: "North", name: "N" }).map((p) => ({
				...p,
				y: Number(p.y) + 100,
			})),
		];
		expect(scatterChart(points, plain, env).summary).toContain(caption);
	});

	it("says the same of groups drawn in panels", () => {
		expect(scatterChart(against, { ...plain, panels: true }, env).summary).toContain(
			"The link between Seats and Revenue differs by group.",
		);
	});

	it("writes that the link differs in the host's own words", () => {
		const words = {
			...GERMAN,
			scatter: { ...GERMAN.scatter, linkByGroup: (x: string, y: string) => `${x}/${y} je Gruppe` },
		};
		expect(scatterChart(against, plain, { ...env, words }).summary).toContain(
			"Seats/Revenue je Gruppe.",
		);
	});

	it.each([
		[
			"every group rising with all points",
			[
				...onLine(10, { slope: 2, group: "North", name: "N" }),
				...onLine(10, { slope: 3, group: "South", name: "S" }),
			],
		],
		[
			"a group against it on too few points to carry a link",
			[
				...onLine(5, { slope: -1, group: "North", name: "N" }),
				...onLine(20, { slope: 2, from: 10, group: "South", name: "S" }),
			],
		],
		["one group only", onLine(12, { slope: 2, group: "North" })],
	])("keeps the link of all points with %s", (_name, points) => {
		expect(scatterChart(points, plain, env).summary).toContain("Revenue tends to rise with Seats.");
	});
});
