import { describe, expect, it } from "vitest";
import {
	barChart,
	columnChart,
	dumbbellChart,
	flowChart,
	gridChart,
	type HoverStop,
	histogramChart,
	measure,
	partsChart,
	type Scene,
	scatterChart,
	treemapChart,
} from "../src/index";
import { anchorOf, type Ink, inkOf, tipPlace } from "../src/scene/tip";
import { env, sized, stopsOf, table, usd } from "./helpers";

// Examples for what the tooltip laws (`tip-place.laws.test.ts`) do not say: where a ranked bar's
// tooltip is anchored for the keyboard, and that on each kind of chart, drawn at a dashboard
// tile's size, no stop's tooltip covers what the stop lights: a bar, a column, a cell, a dot,
// a segment, a ribbon.

describe("a ranked bar's anchor", () => {
	const band = (y: number) => ({ x: 0, y, width: 320, height: 24 });
	const a = { key: "a", x: 80, y: 12, title: "a", items: [], band: band(0), end: 220 };
	const b = { key: "b", x: 80, y: 36, title: "b", items: [], band: band(24), end: 140 };

	it("is past its row's reach for the keyboard, with every row's reach from the scene", () => {
		expect(anchorOf({ snap: "y", stops: [a, b] }, b)).toEqual({
			x: 140,
			y: 36,
			row: { top: 24, bottom: 48 },
			rows: [
				{ top: 0, bottom: 24, end: 220 },
				{ top: 24, bottom: 48, end: 140 },
			],
		});
	});

	it("follows the pointer along its row", () => {
		expect(anchorOf({ snap: "y", stops: [a, b] }, b, { x: 60 })).toMatchObject({ x: 60, y: 36 });
	});
});

/** Whether a shape holds a point, by the crossings of a ray from it. */
function holds(shape: Ink, x: number, y: number) {
	let inside = false;
	let last = shape.at(-1);
	for (const point of shape) {
		if (last !== undefined) {
			const [x0, y0] = last;
			const [x1, y1] = point;
			if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) inside = !inside;
		}
		last = point;
	}
	return inside;
}

/** The size of a tile's tooltip for a stop: a line for its title and one for each value. */
const tipFor = (stop: HoverStop) => ({ width: 180, height: 30 + 20 * stop.items.length });

/** What a stop's tooltip keeps clear of: a ranked bar's row as far as it reaches, else what lights. */
function inkAt(hover: NonNullable<Scene["hover"]>, stop: HoverStop): Ink[] {
	const { band, end } = stop;
	if (hover.snap !== "y" || band === undefined || end === undefined) return inkOf(stop);
	const [top, bottom] = [band.y, band.y + band.height];
	return [
		[
			[band.x, top],
			[end, top],
			[end, bottom],
			[band.x, bottom],
		],
	];
}

/** Whether a tooltip's box, from its corner, holds a point or, every other pixel, any of some ink. */
function covers(place: { left: number; top: number }, tip: Extent, at: Point, ink: readonly Ink[]) {
	const [right, bottom] = [place.left + tip.width, place.top + tip.height];
	if (at.x > place.left && at.x < right && at.y > place.top && at.y < bottom) return true;
	for (let x = place.left + 1; x < right; x += 2)
		for (let y = place.top + 1; y < bottom; y += 2)
			if (ink.some((shape) => holds(shape, x, y))) return true;
	return false;
}

/**
 * The stops whose tooltip covers any of what its stop lights, or the point it is anchored at (a
 * column of zero has no area to cover).
 */
function covering(scene: Scene, sizeOf = tipFor): string[] {
	const { hover } = scene;
	if (hover === undefined) return ["no stops"];
	return stopsOf(scene).flatMap((stop) => {
		const tip = sizeOf(stop);
		const anchor = anchorOf(hover, stop);
		const place = tipPlace(anchor, tip, scene);
		return covers(place, tip, anchor, inkAt(hover, stop)) ? [stop.title] : [];
	});
}

type Extent = { width: number; height: number };
type Point = { x: number; y: number };

const seats = measure("Seats", { whole: true });
const parts = ["Too expensive", "Missing a feature", "Switched", "No longer needed", "Other"].map(
	(label, i) => ({ label, value: [31, 22, 15, 12, 8][i] ?? 1 }),
);

describe("a tooltip on a chart a tile's size", () => {
	it.each([
		["ranked bars", () => barChart(parts, { measure: seats }, env)],
		["columns", () => columnChart(table([[40, 52, 61, 58, 70, 66]]), {}, env)],
		[
			"stacked columns",
			() =>
				columnChart(
					table([
						[40, 52, 61, 58],
						[20, 18, 25, 30],
					]),
					{ arrange: "stacked" },
					env,
				),
		],
		[
			"columns side by side",
			() =>
				columnChart(
					table([
						[40, 52, 61, 58],
						[20, 18, 25, 30],
					]),
					{ arrange: "grouped" },
					env,
				),
		],
		[
			"a heatmap",
			() =>
				gridChart(
					{
						rows: ["Oct", "Sep", "Aug"].map((label) => ({ label })),
						columns: ["0", "1", "2", "3"].map((label) => ({ label })),
						values: [
							[1, 0.9, 0.84, 0.8],
							[1, 0.91, 0.85, 0.79],
							[1, 0.89, 0.83, 0.78],
						],
					},
					{ measure: measure("Retention", { percent: true }) },
					env,
				),
		],
		[
			"a dumbbell",
			() =>
				dumbbellChart(
					[
						{ label: "Asia Pacific", from: 12.1, to: 6.6 },
						{ label: "Europe", from: 9.4, to: 8.1 },
						{ label: "Latin America", from: 11.2, to: 12.5 },
					],
					{ measure: usd, fromLabel: "Last year", toLabel: "This year" },
					env,
				),
		],
		["a histogram", () => histogramChart([1, 2, 2, 3, 3, 3, 4, 4, 5, 9], { measure: seats }, env)],
		[
			"bubbles",
			() =>
				scatterChart(
					[
						{ label: "A", x: 1, y: 2, size: 5 },
						{ label: "B", x: 4, y: 3, size: 40 },
						{ label: "C", x: 6, y: 1, size: 12 },
					],
					{ x: seats, y: usd, size: seats },
					env,
				),
		],
		["a parts bar", () => partsChart(parts, { measure: seats }, env)],
		["a treemap", () => treemapChart(parts, { measure: seats }, env)],
		[
			"a flow",
			() =>
				flowChart(
					{
						links: [
							{ from: "Started", to: "Kept", value: 30 },
							{ from: "Started", to: "Left", value: 70 },
							{ from: "Left", to: "Came back", value: 10 },
						],
					},
					{ measure: seats },
					env,
				),
		],
	])("covers none of what its stop lights, on %s", (_kind, draw) => {
		expect(covering(draw())).toEqual([]);
	});

	it("covers no column of zero, nor an empty bin, though they have no area", () => {
		expect(covering(columnChart(table([[0, 0, 30, 0, 40, 0]]), {}, env))).toEqual([]);
		expect(covering(histogramChart([1, 1, 2, 9, 9, 9], { measure: seats }, env))).toEqual([]);
	});

	it("finds a clear place off the four sides of a node with its name beside it, in a short chart", () => {
		const links = [
			{ from: "Started", to: "Kept", value: 30 },
			{ from: "Started", to: "Left", value: 70 },
			{ from: "Left", to: "Came back", value: 10 },
		];
		const scene = flowChart({ links }, { measure: seats }, sized(375, 220));
		expect(covering(scene, () => ({ width: 223, height: 92 }))).toEqual([]);
	});
});
