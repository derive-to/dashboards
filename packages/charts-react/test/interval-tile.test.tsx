import { type HoverStop, intervalChart } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { measureOf } from "../src/from-answer";
import { CHARTS_RENDERERS, IntervalTile } from "../src/index";
import { selectOf } from "../src/tiles";
import { answer, openOf, planOf, sealedProps, tileEnv, tileProps } from "./answer-parts";
import { weekly } from "./answers";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The interval tile: each value of a field an estimate on the span from its low to its high,
// judged by a line when the widget names one. What it draws of the answers it takes, each of its
// display options, what it draws instead of an answer it cannot read and what it says of it,
// the rows it leaves out because their numbers make no interval, and which row a click opens.

const SIZE = { width: 520, height: 300 };
const ENV = tileEnv(SIZE);

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const VARIANT: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Variant",
	type: "string",
	member: "test.variant",
};
const share = (id: string, label: string, role: "measure" | "calc"): ResultColumn => ({
	id,
	role,
	label,
	type: "float",
	format: "percent",
	fraction: true,
	additive: false,
});
const LIFT = share("m1", "Lift", "measure");
const LOW = share("c1", "Lift low", "calc");
const HIGH = share("c2", "Lift high", "calc");
const NO_CHANGE = share("c3", "No change", "calc");
const VISITS: ResultColumn = { id: "m2", role: "measure", label: "Visits", type: "int" };

/** Each variant's lift with its low and high, a line of no change in every row, and the total. */
const variants = answer(
	[VARIANT, LIFT, LOW, HIGH, NO_CHANGE],
	[
		["Shorter form", 0.042, 0.011, 0.073, 0],
		["Annual plan", 0.008, -0.024, 0.04, 0],
		["Longer trial", -0.03, -0.059, -0.002, 0],
		[{ mark: "all" }, 0.01, 0, 0.02, 0],
	],
);

const ROWS = [
	{ key: '"Shorter form"', label: "Shorter form", value: 0.042, low: 0.011, high: 0.073 },
	{ key: '"Annual plan"', label: "Annual plan", value: 0.008, low: -0.024, high: 0.04 },
	{ key: '"Longer trial"', label: "Longer trial", value: -0.03, low: -0.059, high: -0.002 },
];

const ENDS = { low: "c1", high: "c2" };

/** An interval tile's props for an answer, with the widget's display options and a drill. */
function intervalProps(of: TileAnswer, display: Record<string, unknown> = ENDS) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "interval", drill),
		drill,
		widget: { kind: "interval", title: "Lift by variant", queries: {}, display },
	};
}

/** What an interval tile draws of an answer: its kind, what it says under it, and what it leaves out. */
function drawnBy(props: TileRendererProps) {
	const plan = planOf(props, "interval");
	const scene = plan?.draw(ENV);
	return {
		drew: plan?.drew,
		scene,
		footnote: scene?.footnote,
		titles: scene?.hover?.stops.map((stop) => stop.title),
		notDrawn: plan?.notDrawn,
		empty: plan?.empty,
	};
}

/** The rows each stop opens, by its title: every value of a row opens that one row. */
function opensOf(props: TileRendererProps) {
	const plan = planOf(props, "interval");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const opened = (stop: HoverStop) => {
		const rows = stop.items.map((item) =>
			plan === undefined ? "no plan" : JSON.stringify(openOf(plan, stop, item)),
		);
		return [...new Set(rows)].map((row): unknown => (row === undefined ? row : JSON.parse(row)));
	};
	return stops.map((stop) => [stop.title, ...opened(stop)]);
}

/** Whether each row offers to open, under a tile's drill. */
function offered(props: TileRendererProps) {
	const plan = planOf(props, "interval");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return stops.map((stop) => [
		stop.title,
		stop.items.some((item) => selectable?.(stop, item) === true),
	]);
}

/** The interval chart a tile of the variants should draw, with these options. */
const expected = (props: TileRendererProps, more: Record<string, unknown>) =>
	intervalChart(ROWS, { measure: measureOf(LIFT, props), intervalLabel: "", ...more }, ENV);

/** How a tile's chart box says what sizes it: `content` when it is as tall as its chart asks. */
const fitOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".dd-chart")?.dataset.fit;

describe("an interval tile", () => {
	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.interval).toBe(IntervalTile);
	});

	it("draws each estimate on its interval, the span named as the widget names it", () => {
		const props = intervalProps(variants, { ...ENDS, intervalLabel: "95% interval" });
		const { drew, scene, notDrawn, empty } = drawnBy(props);
		expect([drew, empty]).toEqual(["interval", false]);
		expect(scene).toEqual(expected(props, { intervalLabel: "95% interval" }));
		// A value the widget names as no end and no line is the table's.
		expect(notDrawn).toEqual(["No change"]);
	});

	it("names the span by its two ends when the widget does not name it", () => {
		const props = intervalProps(variants);
		const named = ENGLISH.drillRange("Lift low", "Lift high");
		expect(drawnBy(props).scene).toEqual(expected(props, { intervalLabel: named }));
		const blank = intervalProps(variants, { ...ENDS, intervalLabel: "  " });
		expect(drawnBy(blank).scene).toEqual(expected(blank, { intervalLabel: named }));
	});

	it("judges each interval by the line the widget names, its label the line's name", () => {
		const display = { ...ENDS, reference: "c3", intervalLabel: "95% interval" };
		const props = intervalProps(variants, display);
		const reference = { value: 0, label: "No change" };
		const { scene, notDrawn } = drawnBy(props);
		expect(scene).toEqual(expected(props, { intervalLabel: "95% interval", reference }));
		expect(notDrawn).toEqual([]);
	});

	it("draws no line at a value that differs between rows, and says so", () => {
		const varied = {
			...variants,
			rows: variants.rows.map((row, at) => [...row.slice(0, 4), at]),
		};
		const props = intervalProps(varied, { ...ENDS, reference: "c3" });
		const { drew, footnote, scene } = drawnBy(props);
		expect(drew).toBe("interval");
		expect(footnote).toMatch(/No line is drawn at No change: it is not one value in every row/u);
		// The marks are those of the chart with no line.
		const unjudged = expected(props, {
			intervalLabel: ENGLISH.drillRange("Lift low", "Lift high"),
		});
		expect(scene?.nodes).toEqual(unjudged.nodes);
		expect(scene?.nodes).not.toEqual(
			drawnBy(intervalProps(variants, props.widget.display)).scene?.nodes,
		);
	});

	it("draws no line in another unit than the estimates, and says so", () => {
		// A line that says no reading of its own takes the estimates'; this one states dollars.
		const target: ResultColumn = {
			id: "c3",
			role: "calc",
			label: "No change",
			type: "int",
			unit: "USD",
		};
		const counted = { ...variants, columns: [VARIANT, LIFT, LOW, HIGH, target] };
		const { footnote } = drawnBy(intervalProps(counted, { ...ENDS, reference: "c3" }));
		expect(footnote).toMatch(/it is in another unit than the estimates/u);
	});

	it("opens a row's own row, with the estimate it is of", () => {
		expect(opensOf(intervalProps(variants))).toEqual([
			["Shorter form", { row: 0, entry: "m1" }],
			["Annual plan", { row: 1, entry: "m1" }],
			["Longer trial", { row: 2, entry: "m1" }],
		]);
	});

	it("opens a row's row on a click, as the drill is asked to", () => {
		const props = intervalProps(variants);
		const scene = planOf(props, "interval")?.draw(ENV);
		const trial = scene?.hover?.stops.find((stop) => stop.title === "Longer trial")?.items[0];
		render(<IntervalTile {...props} />);
		fireEvent.click(screen.getByRole("group"), { clientX: trial?.x, clientY: trial?.y });
		expect(props.drill.opened).toEqual([[2, "m1"]]);
	});

	it("offers to open a row only where its row opens: never one the server sealed closed", () => {
		const sealed = sealedProps(variants, "interval", 1);
		const props = { ...sealed, widget: { ...sealed.widget, display: ENDS } };
		expect(offered(props)).toEqual([
			["Shorter form", true],
			["Annual plan", false],
			["Longer trial", true],
		]);
	});

	it("leaves out a row whose low is above its high, says why, and draws the rest", () => {
		const broken = {
			...variants,
			rows: [...variants.rows.slice(0, 2), ["Longer trial", -0.03, -0.002, -0.059, 0]],
		};
		const props = intervalProps(broken);
		const { drew, titles, footnote } = drawnBy(props);
		expect([drew, titles]).toEqual(["interval", ["Shorter form", "Annual plan"]]);
		expect(footnote).toMatch(/Longer trial \(its low is above its high\)/u);
		expect(() => render(<IntervalTile {...props} />)).not.toThrow();
	});

	it("explains a rejected interval even when every returned row is invalid", () => {
		const given = { ...variants, rows: [["Annual plan", 20000000, 20000000, 19999999.99, 0]] };
		const { container } = render(<IntervalTile {...intervalProps(given)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toContain(
			"its low is above its high",
		);
	});

	it("leaves out a row whose estimate is outside its interval, and says why", () => {
		const outside = {
			...variants,
			rows: [["Shorter form", 0.09, 0.011, 0.073, 0], ...variants.rows.slice(1)],
		};
		const { titles, footnote } = drawnBy(intervalProps(outside));
		expect(titles).toEqual(["Annual plan", "Longer trial"]);
		expect(footnote).toMatch(/Shorter form \(its estimate is outside its interval\)/u);
	});

	it("draws bars when the widget names no low and high, and says what it needs", () => {
		const { drew, footnote } = drawnBy(intervalProps(variants, {}));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/needs a low and a high/u);
	});

	it("draws bars when a named end is no value of the answer, and says so", () => {
		const { drew, footnote } = drawnBy(intervalProps(variants, { low: "c1", high: "c9" }));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/low and high must be values of its query/u);
	});

	it("draws bars when there is no estimate besides the two ends", () => {
		const ends = answer([VARIANT, LOW, HIGH], [["Shorter form", 0.011, 0.073]]);
		const { drew, footnote } = drawnBy(intervalProps(ends));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/needs an estimate/u);
	});

	it("draws bars when the ends are in another unit than the estimate", () => {
		const mixed = answer([VARIANT, VISITS, LOW, HIGH], [["Shorter form", 400, 0.011, 0.073]]);
		const { drew, footnote } = drawnBy(intervalProps(mixed));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/must be in its estimate's unit/u);
	});

	it("draws an answer over time as columns, and says it has no time axis", () => {
		const { drew, footnote } = drawnBy(intervalProps(weekly));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/no time axis/u);
	});

	it("says it has no data when no row has an estimate, and draws no chart", () => {
		const none = answer([VARIANT, LIFT, LOW, HIGH], [["Shorter form", null, null, null]]);
		expect(drawnBy(intervalProps(none)).empty).toBe(true);
		const { container } = render(<IntervalTile {...intervalProps(none)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
	});

	it("is as tall as its rows ask, on a dashboard that sizes tiles by what they hold", () => {
		const { container } = render(<IntervalTile {...intervalProps(variants)} fit />);
		expect(fitOf(container)).toBe("content");
	});

	it("names its picture to a screen reader as an interval chart", () => {
		const { container } = render(<IntervalTile {...intervalProps(variants)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Lift by variant", kind: "interval", points: 3 }),
		);
	});
});
