import { describe, expect, it } from "vitest";
import { type Env, measure, type Scene, type SceneNode, tableMeasure } from "../src/index";
import { type DumbbellRow, dumbbellChart } from "../src/kinds/dumbbell";
import { type ScatterPoint, scatterChart } from "../src/kinds/scatter";
import { covers, labelBox } from "../src/layout/place-labels";

// One case for each rule a scatter or a dumbbell keeps that a law over all data cannot say:
// which dots are named, what the size cap does, when a legend appears, what the summary dares
// to say, and how a dumbbell colours and draws a change.

const env: Env = { width: 640, height: 360, measure: tableMeasure, locale: "en-US" };
const seats = measure("Seats", { whole: true });
const revenue = measure("Revenue", { currency: "USD" });
const tickets = measure("Tickets", { whole: true });

/** The nodes of one part and kind. */
const of = <K extends SceneNode["kind"]>(scene: Scene, part: string, kind: K) =>
	scene.nodes.filter(
		(n): n is Extract<SceneNode, { kind: K }> => n.kind === kind && n.part === part,
	);
const texts = (scene: Scene, part: string) => of(scene, part, "text").map((n) => n.text);
/** Each dot's radius by the point's place. */
const radii = (scene: Scene) =>
	Object.fromEntries(of(scene, "dot", "circle").map((d) => [d.key ?? "", d.r]));

/** The box of each dot's name, as it was set. */
const nameBoxes = (scene: Scene) =>
	of(scene, "point-label", "text").map((t) =>
		labelBox(
			{ x: t.x, y: t.y, anchor: t.anchor ?? "start" },
			{ width: tableMeasure(t.text, { size: t.size }), height: t.size },
		),
	);

/** Points on a line that rises, or one that wobbles with no direction. */
const rising = (count: number): ScatterPoint[] =>
	Array.from({ length: count }, (_v, i) => ({
		label: `P${String(i)}`,
		x: i * 10,
		y: i * 100 + (i % 3) * 20,
	}));
const flat: ScatterPoint[] = [3, 9, 1, 8, 2, 9, 1, 7].map((y, i) => ({
	label: `F${String(i)}`,
	x: i,
	y,
}));

/** Twenty ordinary sizes and one huge one. */
const withOutlier = (huge: number): ScatterPoint[] => [
	...Array.from({ length: 20 }, (_v, i) => ({ label: `A${String(i)}`, x: i, y: i, size: 10 + i })),
	{ label: "Huge", x: 30, y: 30, size: huge },
];

describe("a scatter", () => {
	it("names only the notable dots by default, every dot with all, or those listed", () => {
		const points = rising(20);
		const scene = (label: "notable" | "all" | readonly string[]) =>
			texts(scatterChart(points, { x: seats, y: revenue, label }, env), "point-label").length;
		expect(scene("notable")).toBeLessThanOrEqual(8);
		expect(scene("all")).toBeGreaterThan(scene("notable"));
		expect(
			texts(
				scatterChart(points, { x: seats, y: revenue, label: ["P3", "P7"] }, env),
				"point-label",
			),
		).toEqual(["P3", "P7"]);
	});

	it("never lets a name cover a dot, even among crowded dots", () => {
		const crowd = Array.from({ length: 40 }, (_v, i) => ({
			label: `Crowd ${String(i)}`,
			x: i % 7,
			y: Math.floor(i / 7),
		}));
		const scene = scatterChart(crowd, { x: seats, y: revenue, label: "all" }, env);
		const dots = of(scene, "dot", "circle").map((d) => ({ x: d.cx, y: d.cy, r: d.r }));
		expect(nameBoxes(scene).flatMap((box) => dots.filter((dot) => covers(box, dot)))).toEqual([]);
	});

	it("keeps many groups' legend to two rows and counts the groups left out", () => {
		const nine = Array.from({ length: 9 }, (_v, i) => ({
			label: `P${String(i)}`,
			x: i,
			y: i * i,
			group: `Customer segment number ${String(i + 1)}`,
		}));
		const scene = scatterChart(nine, { x: seats, y: revenue }, { ...env, width: 320, height: 200 });
		const legend = of(scene, "legend", "text");
		expect(new Set(legend.map((t) => t.y)).size).toBeLessThanOrEqual(2);
		expect(legend.at(-1)?.text).toMatch(/^and \d+ more$/u);
		expect(scene.plot.height).toBeGreaterThan(40);
		expect(of(scene, "tick", "text").every((t) => t.y + t.size <= 200)).toBe(true);
	});

	it("caps sizes at the 95th percentile, so one huge value shrinks no other dot", () => {
		const options = { x: seats, y: revenue, size: tickets };
		const some = radii(scatterChart(withOutlier(60), options, env));
		const vast = radii(scatterChart(withOutlier(60_000), options, env));
		expect(vast["5"]).toBe(some["5"]);
		expect(vast["20"]).toBe(18);
	});

	it("draws the largest dots first, so small ones stay on top", () => {
		const scene = scatterChart(withOutlier(500), { x: seats, y: revenue, size: tickets }, env);
		const drawn = of(scene, "dot", "circle").map((d) => d.r);
		expect(drawn).toEqual(drawn.toSorted((a, b) => b - a));
	});

	it("names groups in a legend only when there is more than one", () => {
		const grouped = (groups: readonly string[]) =>
			of(
				scatterChart(
					groups.map((group, i) => ({ label: `G${String(i)}`, x: i, y: i, group })),
					{ x: seats, y: revenue },
					env,
				),
				"legend",
				"text",
			).length;
		expect(grouped(["Team", "Team"])).toBe(0);
		expect(grouped(["Team", "Starter"])).toBe(2);
	});

	it("says which way the measures move only when the correlation is strong", () => {
		expect(scatterChart(rising(12), { x: seats, y: revenue }, env).summary).toContain(
			"Revenue tends to rise with Seats",
		);
		expect(scatterChart(flat, { x: seats, y: revenue }, env).summary).not.toContain("tends to");
	});

	it("tells a pointer the dot's name, both values, and its size", () => {
		const scene = scatterChart(
			[{ label: "Kite", x: 86, y: 1650, size: 96 }],
			{ x: seats, y: revenue, size: tickets },
			env,
		);
		expect(scene.hover?.snap).toBe("nearest");
		expect(scene.hover?.stops[0]?.title).toBe("Kite");
		expect(scene.hover?.stops[0]?.items.map((i) => `${i.label} ${i.value}`)).toEqual([
			"Seats 86",
			"Revenue $1,650",
			"Tickets 96",
		]);
	});
});

const retention = (better?: "up" | "down") =>
	measure("Retention", { percent: true, ...(better === undefined ? {} : { better }) });
const ROWS: readonly DumbbellRow[] = [
	{ label: "Rose", from: 0.7, to: 0.8 },
	{ label: "Fell", from: 0.9, to: 0.6 },
	{ label: "New", from: null, to: 0.5 },
	{ label: "Gone", from: 0.4, to: null },
];
const dumbbell = (better?: "up" | "down") =>
	dumbbellChart(
		ROWS,
		{ measure: retention(better), fromLabel: "Last year", toLabel: "This year", sort: "given" },
		env,
	);
/** A change in a share, in points. */
const pts = (change: number) =>
	`${change > 0 ? "+" : "−"}${String(Math.round(Math.abs(change) * 100))} pts`;
/** Each bar's colour by its row. */
const barPaints = (scene: Scene) =>
	Object.fromEntries(of(scene, "bar", "rect").map((b) => [b.key ?? "", b.fill]));

describe("a dumbbell", () => {
	it.each([
		["up", { Rose: "--dd-good", Fell: "--dd-danger" }],
		["down", { Rose: "--dd-danger", Fell: "--dd-good" }],
		[undefined, { Rose: "--dd-series-1", Fell: "--dd-series-1" }],
	] as const)("colours a change by the measure's better way (%s)", (better, paints) => {
		expect(barPaints(dumbbell(better))).toEqual(paints);
	});

	it("draws no bar for a row with a missing end, but shows the end it has", () => {
		const scene = dumbbell("up");
		expect(Object.keys(barPaints(scene))).toEqual(["Rose", "Fell"]);
		expect(of(scene, "to", "circle")).toHaveLength(3);
		expect(of(scene, "from", "circle")).toHaveLength(3);
		expect(texts(scene, "value")).toEqual(["80% ↑", "60% ↓", "50%"]);
	});

	it("names the two dots in a key, and says which row moved most", () => {
		const scene = dumbbell("up");
		expect(texts(scene, "key")).toEqual(["Last year", "This year"]);
		expect(scene.summary).toContain("Moved most: Fell, from 90% to 60%");
	});

	it("tells a pointer the value now, and the change as its two values, never a share", () => {
		const stop = dumbbell("up").hover?.stops[0];
		expect(stop?.band).toBeDefined();
		expect(stop?.items[0]).toMatchObject({
			label: "This year",
			value: "80%",
			aside: "Last year 70% → 80%",
		});
		expect(dumbbell("up").summary).not.toMatch(/[+−]\d+%/u);
	});

	it("writes a change in points when told how", () => {
		const scene = dumbbellChart(
			ROWS,
			{
				measure: retention("up"),
				fromLabel: "Last year",
				toLabel: "This year",
				sort: "given",
				points: pts,
			},
			env,
		);
		expect(scene.hover?.stops[0]?.items[0]?.aside).toBe("Last year 70%, +10 pts");
		expect(scene.summary).toContain("Moved most: Fell, from 90% to 60% (−30 pts).");
	});

	it("draws the rows that fit less one, and says how many more there are", () => {
		const twenty = Array.from({ length: 20 }, (_v, i) => ({
			label: `Plan ${String(i + 1)}`,
			from: 0.5,
			to: 0.5 + i / 100,
		}));
		const scene = dumbbellChart(
			twenty,
			{ measure: retention("up"), fromLabel: "Then", toLabel: "Now", sort: "given" },
			{ ...env, width: 480, height: 300 },
		);
		const names = texts(scene, "name");
		expect(names).toEqual(twenty.slice(0, names.length).map((r) => r.label));
		expect(texts(scene, "more")).toEqual([`and ${String(20 - names.length)} more`]);
		expect(scene.summary).toContain(`${String(names.length)} of 20 shown`);
	});

	it("keeps its plot in the picture with numbers near a billion in a small card", () => {
		const big = [{ label: "Huge", from: 987_654_321, to: 999_999_999 }];
		const scene = dumbbellChart(
			big,
			{ measure: revenue, fromLabel: "Then", toLabel: "Now" },
			{ ...env, width: 120, height: 80 },
		);
		expect(scene.plot.width).toBeGreaterThanOrEqual(40);
		expect(scene.plot.x + scene.plot.width).toBeLessThanOrEqual(120);
	});
});
