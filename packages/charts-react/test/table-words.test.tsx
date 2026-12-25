import {
	type HoverStop,
	measure,
	multiplesChart,
	partsChart,
	type Scene,
	tableMeasure,
	timeBuckets,
	treemapChart,
} from "@derive-to/dashboards-charts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SceneTable, sameTable } from "../src/Reader";
import { readTable } from "../src/table";
import { planOf, tileEnv, tileProps } from "./answer-parts";
import { weekly } from "./answers";
import { SCENE } from "./scenes";

// The hidden table is most of a chart's elements. Law: drawing it costs one page, whatever the
// size of the chart. A chart drawn again at a new size reads the values of the one page it shows
// (at most 512 cells), never the whole table, and never compares the whole table with the last.

afterEach(cleanup);

/** A scene of so many stops of 12 series, counting how many stops' values are read. */
function counted(stops: number) {
	const reads = { count: 0 };
	const columns = Array.from({ length: 12 }, (_c, i) => ({ key: `s${i}`, label: `Series ${i}` }));
	const stop = (r: number): HoverStop => ({
		key: String(r),
		title: `Day ${r}`,
		x: r,
		y: 0,
		get items() {
			reads.count += 1;
			return columns.map((c, i) => ({
				...c,
				value: String(r + i),
				color: "--dd-series-1",
				x: r,
				y: i,
			}));
		},
	});
	const scene = (): Scene => ({
		...SCENE,
		hover: { snap: "x", columns, stops: Array.from({ length: stops }, (_s, r) => stop(r)) },
	});
	return { reads, scene };
}

describe("law: the hidden table costs one page", () => {
	it.each([100, 10_000])("of %i stops, it reads the values of one page", (stops) => {
		const { reads, scene } = counted(stops);
		render(<SceneTable scene={scene()} caption="Visits" />);
		// A page of 12 columns holds 512 / 12 = 42 rows.
		expect(reads.count).toBeLessThanOrEqual(42);
	});

	it("drawn again for a new scene (a new size), reads one page again, not the table", () => {
		const { reads, scene } = counted(10_000);
		const { rerender } = render(<SceneTable scene={scene()} caption="Visits" />);
		const first = reads.count;
		rerender(<SceneTable scene={scene()} caption="Visits" />);
		expect(reads.count - first).toBeLessThanOrEqual(42);
	});
});

describe("the hidden table of a chart drawn again", () => {
	/** A line tile's scene for an answer at a width. */
	function at(width: number) {
		const plan = planOf(tileProps(weekly, "line"), "line");
		if (plan === undefined) throw new Error("The answer has no value to draw.");
		return plan.draw(tileEnv({ width, height: 280 }));
	}

	it("is drawn again when its scene, its caption or its word for no value change", () => {
		const scene = at(480);
		expect(sameTable({ scene }, { scene })).toBe(true);
		expect(sameTable({ scene: at(480) }, { scene: at(520) })).toBe(false);
		expect(sameTable({ scene, caption: "Tasks" }, { scene, caption: "Hours" })).toBe(false);
		expect(sameTable({ scene }, { scene, noValue: "–" })).toBe(false);
	});
});

describe("the hidden table of small multiples with no room for every series", () => {
	it("holds every series, those not drawn with their values too", () => {
		const visits = measure("Visits");
		const scene = multiplesChart(
			{
				x: timeBuckets("2026-01-01", { grain: "month", count: 2 }),
				series: Array.from({ length: 7 }, (_s, i) => ({
					key: `s${i}`,
					label: `Team ${i}`,
					measure: visits,
					values: [10 + i, 12 + i],
				})),
			},
			{},
			{ width: 400, height: 240, measure: tableMeasure },
		);
		expect(scene.left?.length).toBeGreaterThan(0);
		const table = readTable(scene);
		expect(table.columns).toHaveLength(7);
		expect(table.row(0)?.cells.filter((cell) => cell !== undefined)).toHaveLength(7);
	});
});

/** Every row of a scene's table, its name before its cells. */
function tableRows(scene: Scene): (string | undefined)[][] {
	const table = readTable(scene);
	return Array.from({ length: table.size }, (_r, i) => {
		const row = table.row(i);
		return row === undefined ? [] : [row.label, ...Array.from(row.cells)];
	});
}

describe("the hidden table of a chart of a whole", () => {
	const hours = measure("Support hours");
	const channels = [
		{ label: "Email", value: 412 },
		{ label: "Chat", value: 389 },
		{ label: "Phone", value: null },
		{ label: "Adjustments", value: -24 },
	];
	const env = { width: 480, height: 240, measure: tableMeasure };

	const phone = ["Phone", undefined, "no value, not in the shares"];
	const adjustments = ["Adjustments", "−24", "below zero, not drawn"];

	// A parts chart in the order given keeps its parts with no mark so; a treemap lays its parts
	// by value, and names them so too.
	it.each([
		["parts", partsChart(channels, { measure: hours }, env), [phone, adjustments]],
		["treemap", treemapChart(channels, { measure: hours }, env), [adjustments, phone]],
	])(
		"of %s carries the parts with no mark after those drawn, each with why",
		(_kind, scene, unseen) => {
			expect(readTable(scene).columns.map((column) => column.label)).toEqual([
				"Support hours",
				"Share of those above zero",
			]);
			expect(tableRows(scene)).toEqual([
				["Email", "412", "51.44%"],
				["Chat", "389", "48.56%"],
				...unseen,
			]);
		},
	);
});
