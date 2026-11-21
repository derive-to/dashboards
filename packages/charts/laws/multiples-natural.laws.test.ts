import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Box,
	type Env,
	type MultiplesOptions,
	multiplesChart,
	type Scene,
	type SceneNode,
	type TimeTable,
	tableMeasure,
} from "../src/index";
import { GAP, PANEL, panelGrid } from "../src/kinds/multiples-grid";
import { headRoom } from "../src/kinds/multiples-head";
import { END_ROOM } from "../src/kinds/time-chart";
import { LINE, SPACE, TEXT } from "../src/theme";
import { headers, measures } from "./arbitraries";
import { fromJanuary } from "./every-kind-cases";
import { countsHidden } from "./multiples-left";
import { noneOverlap, panelsIn, unpanelled } from "./multiples-panels";
import { allBounds, type Bounds, flat, of, stopsOf } from "./scene";

// Laws of how tall small multiples ask to be (`Scene.natural`) and of a panel's head. Given the
// height it asks for, the chart draws a panel of every series and leaves none out; asked only
// for that height (`Env.sizing`), it answers the same and places no panel. The width alone says
// how many panels across and whether their heads take one line or two. Below the height it asks
// for, a panel is never lower than its least, and a series is left out only when no row more
// fits. A name is cut only when it is wider than its whole panel. No panel reaches into another.

/** Names as hosts send them: short, long, and some too long to share a narrow panel's line. */
const NAMES = [
	"EU",
	"Pro",
	"Too expensive",
	"Missing features",
	"Only needed it for a project",
	"Switching to another product",
	"Customer service was slow to answer every question we asked",
];

/** Series over months, each with a value in every bucket, so every panel can be found by its stops. */
const tables: fc.Arbitrary<TimeTable> = fc
	.record({
		rows: fc.array(
			fc.array(fc.integer({ min: -2000, max: 90_000 }), { minLength: 12, maxLength: 12 }),
			{
				minLength: 1,
				maxLength: 24,
			},
		),
		buckets: fc.integer({ min: 2, max: 12 }),
		labels: fc.array(fc.constantFrom(...NAMES), { minLength: 24, maxLength: 24 }),
		measure: measures,
	})
	.map(({ rows, buckets, labels, measure }) =>
		fromJanuary(
			rows.map((row) => row.slice(0, buckets)),
			{ measure, named: rows.map((_r, i) => ({ key: `s${String(i)}`, label: labels[i] ?? "EU" })) },
		),
	);

/** A host's options: a header or none, one scale or each its own. */
const looks: fc.Arbitrary<MultiplesOptions> = fc
	.record({ header: headers, shared: fc.boolean() })
	.map(({ header, shared }) => ({ ...header, shared }));

/** A chart at a width from a phone's tile to a wide page, and a height to try below the one it asks for. */
const charts = fc.record({
	table: tables,
	look: looks,
	width: fc.integer({ min: 280, max: 1600 }),
	below: fc.double({ min: 0.2, max: 1, noNaN: true }),
});

/** The most a tile told to fit grows: the cap a chart asking for more is drawn at. */
const CAPPED = 560;

const sized = (width: number, height: number): Env => ({
	width,
	height,
	measure: tableMeasure,
	locale: "en-US",
});

/** The chart drawn at a width and a height. */
const drawAt =
	(table: TimeTable, look: MultiplesOptions, width: number) =>
	(height: number): Scene =>
		multiplesChart(table, look, sized(width, height));

/** The height a chart asks for, laid out at any height: it must ask for one. */
function naturalOf(draw: (height: number) => Scene): number {
	const { natural } = draw(400);
	if (natural === undefined) throw new Error("asks for no height");
	return natural;
}

/** Each panel: its series' key, its plot (where its stops are lit), its name and its value. */
function panelsOf(scene: Scene) {
	const stops = stopsOf(scene);
	return panelsIn(scene).flatMap((group) => {
		const plot = stops.find((stop) => stop.items[0]?.key === group.key)?.plot;
		const texts = flat([group]).filter((n) => n.kind === "text");
		const name = texts.find((n) => n.part === "name");
		const value = texts.find((n) => n.part === "value");
		return plot === undefined ? [] : [{ key: String(group.key), group, plot, name, value }];
	});
}

type Panel = ReturnType<typeof panelsOf>[number];

/** How many panels across: the plots' lefts, one a column. */
const columnsIn = (scene: Scene) => new Set(panelsOf(scene).map((p) => p.plot.x)).size;

/** A panel's head width: from its name's left to its cell's right, past its plot by the end dot's room. */
const headWidth = (panel: Panel) =>
	panel.plot.x + panel.plot.width + END_ROOM - (panel.name?.x ?? panel.plot.x);

/** The width a series' name and last value take on one line, apart by the room between them. */
function besideWidth(series: TimeTable["series"][number]) {
	const last = series.values.findLast((v) => v !== null);
	if (last === undefined || last === null) return 0;
	return (
		tableMeasure(series.label, TEXT.name) +
		SPACE.names +
		tableMeasure(series.measure.text(last), TEXT.value)
	);
}

/** The heights a law is checked at: the one asked for, the most a tile grows, and one below what it asks. */
const heightsOf = (natural: number, below: number) => [
	natural,
	Math.min(natural, CAPPED),
	Math.max(60, Math.round(natural * below)),
];

/**
 * Every way a scene's heads break the rule: lines that differ from panel to panel; one line when
 * a series' name does not fit beside its value in the narrowest head, or two when every one
 * does; a name cut that fits its panel whole; plots of more than one size, or rows out of line.
 */
function headsOff(scene: Scene, table: TimeTable): string[] {
	const panels = panelsOf(scene);
	if (panels.length === 0) return [];
	const narrowest = Math.min(...panels.map((p) => headWidth(p)));
	const owed = table.series.some((s) => besideWidth(s) > narrowest + 1) ? LINE.name : 0;
	const loose = table.series.some((s) => besideWidth(s) > narrowest - 1) ? LINE.name : 0;
	const lines = panels.flatMap(({ name, value }) =>
		name === undefined || value === undefined ? [] : [Math.round(value.y - name.y)],
	);
	const columns = columnsIn(scene);
	const rows = new Set(panels.map((p) => p.plot.y)).size;
	const sizes = new Set(
		panels.map((p) => `${p.plot.width.toFixed(3)}×${p.plot.height.toFixed(3)}`),
	);
	return [
		...lines.flatMap((gap) =>
			gap === owed || gap === loose ? [] : [`a head ${String(gap)} apart`],
		),
		...panels.flatMap((p) =>
			p.name?.kind === "text" &&
			p.name.full !== undefined &&
			tableMeasure(p.name.full, TEXT.name) <= headWidth(p) - 1
				? [`${p.key}: cut though it fits`]
				: [],
		),
		...(sizes.size > 1 ? [`plots of ${String(sizes.size)} sizes`] : []),
		...(rows === Math.ceil(panels.length / columns) ? [] : [`${String(rows)} rows of plots`]),
	];
}

/** Each panel's marks as one box, its texts measured. */
const boxesOf = (scene: Scene): Bounds[] =>
	panelsIn(scene).map((group: SceneNode) => {
		const all = allBounds({ ...scene, nodes: [group] }, tableMeasure);
		return {
			left: Math.min(...all.map((b) => b.left)),
			top: Math.min(...all.map((b) => b.top)),
			right: Math.max(...all.map((b) => b.right)),
			bottom: Math.max(...all.map((b) => b.bottom)),
		};
	});

/** Bounds as a box. */
const asBox = (b: Bounds): Box => ({
	x: b.left,
	y: b.top,
	width: b.right - b.left,
	height: b.bottom - b.top,
});

describe("small multiples' height", () => {
	it("natural height: drawn at the height it asks for, every series has a panel, none is left out and no line counts the rest", () => {
		fc.assert(
			fc.property(charts, ({ table, look, width }) => {
				const draw = drawAt(table, look, width);
				const scene = draw(naturalOf(draw));
				expect(unpanelled(scene, table)).toEqual([]);
				expect(scene.left).toBeUndefined();
				expect(of(scene, "more", "text")).toEqual([]);
			}),
		);
	});

	it("sizing: asked only how tall it would be, it answers the height a full layout asks for, at any height, and places no panel", () => {
		fc.assert(
			fc.property(charts, ({ table, look, width, below }) => {
				const draw = drawAt(table, look, width);
				const natural = naturalOf(draw);
				const asked = multiplesChart(table, look, { ...sized(width, 300), sizing: true });
				expect(asked.natural).toBe(natural);
				expect(draw(Math.round(natural * below)).natural).toBe(natural);
				expect(panelsIn(asked)).toEqual([]);
				expect(asked.hover).toBeUndefined();
			}),
		);
	});

	it("columns follow the width alone: the same width draws as many panels across at any height", () => {
		fc.assert(
			fc.property(charts, ({ table, look, width, below }) => {
				const draw = drawAt(table, look, width);
				const scenes = heightsOf(naturalOf(draw), below).map((h) => draw(h));
				const across = scenes.filter((s) => panelsIn(s).length > 0).map((s) => columnsIn(s));
				expect(new Set(across).size).toBeLessThanOrEqual(1);
			}),
		);
	});

	it("below its natural height: no plot is lower than its least, and whatever is left out is named", () => {
		fc.assert(
			fc.property(charts, ({ table, look, width, below }) => {
				const draw = drawAt(table, look, width);
				for (const height of heightsOf(naturalOf(draw), below)) {
					const scene = draw(height);
					const low = panelsOf(scene).filter((p) => p.plot.height < PANEL.lowest - 0.001);
					expect(low.map((p) => p.key)).toEqual([]);
					expect(countsHidden(scene, table)).toBe(true);
				}
			}),
		);
	});

	it("head: one line when every name fits beside its value, else two for every panel, plots one size and in line, a name cut only when wider than its panel", () => {
		fc.assert(
			fc.property(charts, ({ table, look, width, below }) => {
				const draw = drawAt(table, look, width);
				for (const height of heightsOf(naturalOf(draw), below))
					expect(headsOff(draw(height), table)).toEqual([]);
			}),
		);
	});

	it("nothing overlaps: no panel's head, plot or time reaches into another's or out of the picture, at the height asked for and capped", () => {
		fc.assert(
			fc.property(charts, ({ table, look, width }) => {
				const draw = drawAt(table, look, width);
				const natural = naturalOf(draw);
				for (const height of [natural, Math.min(natural, CAPPED)]) {
					const boxes = boxesOf(draw(height)).map((b) => asBox(b));
					expect(noneOverlap(boxes)).toBe(true);
					const out = boxes.filter(
						(b) =>
							b.x < -0.5 ||
							b.y < -0.5 ||
							b.x + b.width > width + 0.5 ||
							b.y + b.height > height + 0.5,
					);
					expect(out).toEqual([]);
				}
			}),
		);
	});
});

/** Any room the grid may be laid out in, how many across, and a head of one line or two. */
const grids = fc.record({
	count: fc.integer({ min: 1, max: 40 }),
	room: fc.record({
		x: fc.integer({ min: 0, max: 80 }),
		y: fc.integer({ min: 0, max: 80 }),
		width: fc.integer({ min: 150, max: 1000 }),
		height: fc.integer({ min: 0, max: 900 }),
	}),
	columns: fc.integer({ min: 1, max: 8 }),
	lines: fc.constantFrom(1 as const, 2 as const),
});

describe("the panels' grid below its natural height", () => {
	it("keeps every plot at least its least, and leaves a series out only when no row more of that least fits", () => {
		fc.assert(
			fc.property(grids, ({ count, room, columns, lines }) => {
				const head = headRoom(lines);
				fc.pre(room.height >= head + PANEL.lowest);
				const grid = panelGrid(count, room, { columns, head });
				expect(grid.height - head).toBeGreaterThanOrEqual(PANEL.lowest - 0.001);
				const more = (grid.rows + 1) * (head + PANEL.lowest) + grid.rows * GAP.y;
				expect(grid.shown === count || more > room.height).toBe(true);
			}),
		);
	});
});
