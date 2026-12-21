import { densityChart, type HoverStop } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, seriesSlots, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { answerSwarm, CHARTS_RENDERERS, DensityTile } from "../src/index";
import { selectOf } from "../src/tiles";
import { answer, openOf, planOf, TASKS, tileEnv, tileProps, time, WEEK } from "./answer-parts";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The density tile: how a value is spread over many records, a curve for each group. A row of
// the answer is a record (the query groups by a key field), a second field its group. What it
// draws of each shape of answer it takes, what it does with one it cannot read as records, and
// that a click on a band opens nothing: a band is many records.

const SIZE = { width: 480, height: 240 };
const ENV = tileEnv(SIZE);
const FORMAT = { locale: "en-US", messages: ENGLISH };

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const DEAL: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Deal",
	type: "string",
	member: "deal.id",
};
const OUTCOME: ResultColumn = {
	id: "d2",
	role: "dimension",
	label: "Outcome",
	type: "string",
	member: "deal.outcome",
};
const REGION: ResultColumn = {
	id: "d3",
	role: "dimension",
	label: "Region",
	type: "string",
	member: "deal.region",
};
const DEAL_SIZE: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Deal size",
	type: "decimal",
	unit: "USD",
	additive: true,
};
const DAYS: ResultColumn = {
	id: "m2",
	role: "measure",
	label: "Days to close",
	type: "int",
	additive: false,
};

/** A deal's size: spread over a few thousand, the same every run. */
const sizeOf = (at: number, shift: number) => 1000 + ((at * 37 + shift) % 60) * 150;

/** Forty won deals and thirty-five lost, each a row, its size and the days it took. */
const deals = answer(
	[DEAL, OUTCOME, DEAL_SIZE, DAYS],
	Array.from({ length: 75 }, (_, at) => [
		`deal ${String(at)}`,
		at < 40 ? "Won" : "Lost",
		{ t: "decimal", v: String(sizeOf(at, at < 40 ? 0 : 17)) },
		10 + (at % 20),
	]),
);

/** The same deals with no outcome: one spread. */
const ungrouped = answer(
	[DEAL, DEAL_SIZE],
	Array.from({ length: 40 }, (_, at) => [`deal ${String(at)}`, sizeOf(at, 0)]),
);

/** Deals in eight groups of thirty, more than the palette has colours. */
const eightGroups = answer(
	[DEAL, OUTCOME, DEAL_SIZE],
	Array.from({ length: 240 }, (_, at) => [
		`deal ${String(at)}`,
		`stage ${String(at % 8)}`,
		sizeOf(at, 0),
	]),
);

/** A density tile's props for an answer, with the widget's display options and a drill. */
function densityProps(of: TileAnswer, display: Record<string, unknown> = {}) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "density", drill),
		drill,
		widget: { kind: "density", title: "Deals", queries: {}, display },
	};
}

/** What a density tile draws of an answer: its kind, its scene, and the row each band opens. */
function drawnBy(of: TileAnswer) {
	const plan = planOf(densityProps(of), "density");
	const scene = plan?.draw(ENV);
	const stops = scene?.hover?.stops ?? [];
	const opened = (stop: HoverStop) =>
		stop.items.map((item) => (plan === undefined ? "no plan" : openOf(plan, stop, item)));
	return {
		drew: plan?.drew,
		scene,
		opens: stops.flatMap((stop) => opened(stop)),
		notDrawn: plan?.notDrawn,
		empty: plan?.empty,
		points: plan?.points,
	};
}

/** Whether any band offers to open, under a tile's drill. */
function offersAny(props: TileRendererProps) {
	const plan = planOf(props, "density");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return stops.some((stop) => stop.items.some((item) => selectable?.(stop, item) === true));
}

/** The density chart the reader's own points draw, for an answer. */
function chartOf(of: TileAnswer) {
	const read = answerSwarm({ answer: of, ...FORMAT });
	return densityChart(read.points, { measure: read.measure }, ENV);
}

/** The first band's middle, where a click lands. */
const firstBand = (props: TileRendererProps) => {
	const stop = planOf(props, "density")?.draw(ENV).hover?.stops[0];
	return { clientX: stop?.x, clientY: stop?.y };
};

describe("a density tile", () => {
	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.density).toBe(DensityTile);
	});

	it("draws how the records' values are spread, a curve for each group", () => {
		const { drew, scene, notDrawn, empty, points } = drawnBy(
			answer(
				[DEAL, OUTCOME, DEAL_SIZE],
				deals.rows.map((row) => row.slice(0, 3)),
			),
		);
		expect([drew, notDrawn, empty, points]).toEqual(["density", [], false, 75]);
		expect(scene?.summary).toContain("Won");
		expect(scene?.summary).toContain("Lost");
		expect(scene?.hover?.stops.length).toBeGreaterThan(1);
	});

	it("draws each group in its place in the dashboard's book, whatever order the records come in", () => {
		const slots = seriesSlots();
		const placed = (rows: TileAnswer["rows"]) => {
			const read = answerSwarm({
				answer: answer([DEAL, OUTCOME, DEAL_SIZE], rows),
				slots,
				...FORMAT,
			});
			return new Map(read.points.map((point) => [point.group, point.slot]));
		};
		const rows = deals.rows.map((row) => row.slice(0, 3));
		expect(placed(rows)).toEqual(
			new Map([
				["Won", 0],
				["Lost", 1],
			]),
		);
		expect(placed(rows.toReversed())).toEqual(
			new Map([
				["Lost", 1],
				["Won", 0],
			]),
		);
	});

	it("draws one spread when the records fall into no groups", () => {
		const { drew, scene } = drawnBy(ungrouped);
		expect(drew).toBe("density");
		expect(scene).toEqual(chartOf(ungrouped));
	});

	it("opens nothing from a band, which is many records, and offers none", () => {
		const { opens } = drawnBy(deals);
		expect(opens.length).toBeGreaterThan(0);
		expect(opens.every((open) => open === undefined)).toBe(true);
		const props = densityProps(deals);
		expect(offersAny(props)).toBe(false);
		render(<DensityTile {...props} />);
		fireEvent.click(screen.getByRole("group"), firstBand(props));
		expect(props.drill.opened).toEqual([]);
	});

	it("spreads the first of several values and names the others under the chart", () => {
		const { drew, notDrawn } = drawnBy(deals);
		expect([drew, notDrawn]).toEqual(["density", ["Days to close"]]);
		const { container } = render(<DensityTile {...densityProps(deals)} />);
		expect(container.querySelector(".dd-chart-note")?.textContent).toBe(
			ENGLISH.notDrawn(["Days to close"]),
		);
	});

	it("draws more groups than the palette has colours", () => {
		const { drew, scene } = drawnBy(eightGroups);
		expect(drew).toBe("density");
		expect(scene?.summary).toContain("stage 0");
		expect(scene?.hover?.stops.length).toBeGreaterThan(1);
	});

	it("draws an answer over time as columns over time, and says a density has no time axis", () => {
		const weekly = answer(
			[WEEK, TASKS],
			[
				["2026-11-09", 12],
				["2026-11-16", 5],
			],
			{ time },
		);
		const { drew, scene } = drawnBy(weekly);
		expect(drew).toBe("bar");
		expect(scene?.footnote).toBe(
			"A density has no time axis: it spreads the records' values over the whole period.",
		);
	});

	it("draws values with no field to group by as bars, as a bar tile does, and says it needs one", () => {
		const { drew, scene, notDrawn } = drawnBy(answer([DEAL_SIZE, DAYS], [[4, 10]]));
		expect(drew).toBe("bar");
		expect(scene?.footnote).toBe("A density needs a field to group by: one row for each record.");
		expect(notDrawn).toContain("Days to close");
	});

	it("draws an answer of three fields as a bar tile does: it is no list of records", () => {
		const three = answer(
			[DEAL, OUTCOME, REGION, DEAL_SIZE],
			[
				["deal 1", "Won", "North", 10],
				["deal 2", "Lost", "South", 20],
			],
		);
		const { drew, scene } = drawnBy(three);
		expect(drew).not.toBe("density");
		expect(scene?.footnote).toContain(
			"A density needs at most two fields to group by: each record, then its group.",
		);
	});

	it("says it has no data when no record has a value, and draws no chart", () => {
		const none = answer(
			[DEAL, DEAL_SIZE],
			[
				["deal 1", null],
				["deal 2", null],
			],
		);
		expect(drawnBy(none).empty).toBe(true);
		const { container } = render(<DensityTile {...densityProps(none)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
	});

	it("names its picture to a screen reader as a density chart", () => {
		const { container } = render(<DensityTile {...densityProps(ungrouped)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Deals", kind: "density", points: 40 }),
		);
	});
});
