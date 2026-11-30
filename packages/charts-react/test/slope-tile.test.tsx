import { type HoverStop, slopeChart } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, formatPeriod, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { measureOf } from "../src/from-answer";
import { CHARTS_RENDERERS, SlopeTile } from "../src/index";
import { selectOf } from "../src/tiles";
import { answer, openOf, planOf, receipt, sealedProps, tileEnv, tileProps } from "./answer-parts";
import { weekly } from "./answers";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The slope tile: each value of a field ranked then and ranked now. What it draws of each shape
// of answer it takes (one value against the period before; two values), what it draws instead of
// one it cannot read as a slope and what it says of it, the note when a limit cut the rows, and
// which row a click on a row opens.

const SIZE = { width: 520, height: 320 };
const ENV = tileEnv(SIZE);

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const REGION: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Region",
	type: "string",
	member: "account.region",
};
const REVENUE: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Revenue",
	type: "decimal",
	unit: "USD",
	additive: true,
};
const THEN: ResultColumn = { ...REVENUE, label: "Revenue last quarter" };
const NOW: ResultColumn = { ...REVENUE, id: "m2", label: "Revenue this quarter" };
const SEATS: ResultColumn = { id: "m3", role: "measure", label: "Seats", type: "int" };

const THIS_QUARTER = { from: "2026-07-01T00:00:00.000000Z", to: "2026-10-01T00:00:00.000000Z" };
const LAST_QUARTER = { from: "2026-04-01T00:00:00.000000Z", to: "2026-07-01T00:00:00.000000Z" };

/** Revenue by region this quarter against last: one region with no row last quarter, and the total. */
const compared = answer(
	[REGION, REVENUE],
	[
		["North", 44_100],
		["Capital", 63_700],
		["Lake", 61_200],
		["South", 58_400],
		["Far", 12_000],
		[{ mark: "all" }, 239_400],
	],
	{
		receipt: { ...receipt, range: THIS_QUARTER },
		compare: {
			range: LAST_QUARTER,
			rows: [
				["North", 62_400],
				["Capital", 36_500],
				["Lake", 58_900],
				["South", 41_300],
				[{ mark: "all" }, 199_100],
			],
		},
	},
);

/** Revenue by region in two values, last quarter's first. */
const paired = answer(
	[REGION, THEN, NOW],
	[
		["North", 62_400, 44_100],
		["Capital", 36_500, 63_700],
		["Lake", 58_900, 61_200],
	],
);

/** The same, the regions past the limit folded into Other. */
const pairedOther = answer(
	[REGION, THEN, NOW],
	[
		["North", 62_400, 44_100],
		["Capital", 36_500, 63_700],
		[{ mark: "other" }, 80_000, 90_000],
	],
);

/** A slope tile's props for an answer, with the widget's display options and a drill. */
function slopeProps(of: TileAnswer, more: Partial<TileRendererProps["widget"]> = {}) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "slope", drill),
		drill,
		widget: { kind: "slope", title: "Revenue by region", queries: {}, ...more },
	};
}

/** The row each stop opens, by its title: every value of a row opens that one row. */
function opensOf(props: TileRendererProps) {
	const plan = planOf(props, "slope");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const opened = (stop: HoverStop) => {
		const rows = stop.items.map((item) =>
			plan === undefined ? "no plan" : JSON.stringify(openOf(plan, stop, item)),
		);
		return [...new Set(rows)].map((row): unknown => (row === undefined ? row : JSON.parse(row)));
	};
	return stops.map((stop) => [stop.title, ...opened(stop)]);
}

/** What a slope tile draws of an answer: its kind, what it says under it, and its two columns. */
function drawnBy(props: TileRendererProps) {
	const plan = planOf(props, "slope");
	const scene = plan?.draw(ENV);
	return {
		drew: plan?.drew,
		footnote: scene?.footnote,
		columns: scene?.hover?.columns?.map((column) => column.label),
		notDrawn: plan?.notDrawn,
		empty: plan?.empty,
	};
}

/** Whether each row offers to open, under a tile's drill. */
function offered(props: TileRendererProps) {
	const plan = planOf(props, "slope");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return stops.map((stop) => [
		stop.title,
		stop.items.some((item) => selectable?.(stop, item) === true),
	]);
}

const period = (range: { from: string; to: string }) =>
	formatPeriod(range, { locale: "en-US", messages: ENGLISH }, "UTC");

/** How a tile's chart box says what sizes it: `content` when it is as tall as its chart asks. */
const fitOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".dd-chart")?.dataset.fit;

const AMONG = /Places are counted among the rows shown/u;

describe("a slope tile", () => {
	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.slope).toBe(SlopeTile);
	});

	it("ranks one value against the period before: then is the comparison period's row", () => {
		const props = slopeProps(compared);
		const scene = planOf(props, "slope")?.draw(ENV);
		const rows = [
			{ key: '"North"', label: "North", from: 62_400, to: 44_100 },
			{ key: '"Capital"', label: "Capital", from: 36_500, to: 63_700 },
			{ key: '"Lake"', label: "Lake", from: 58_900, to: 61_200 },
			{ key: '"South"', label: "South", from: 41_300, to: 58_400 },
			{ key: '"Far"', label: "Far", from: null, to: 12_000 },
		];
		const options = {
			measure: measureOf(REVENUE, props),
			fromLabel: period(LAST_QUARTER),
			toLabel: period(THIS_QUARTER),
		};
		expect(scene).toEqual(slopeChart(rows, options, ENV));
		expect(drawnBy(props)).toMatchObject({ drew: "slope", notDrawn: [], empty: false });
	});

	it("names the two ends by their periods' dates, as the drill's change names them", () => {
		expect(drawnBy(slopeProps(compared)).columns).toEqual(["Apr 1 to Jun 30", "Jul 1 to Sep 30"]);
	});

	it("names the ends Before and Now where the answer gives no range of its own", () => {
		const { range: _range, ...unranged } = compared.receipt;
		const columns = drawnBy(slopeProps({ ...compared, receipt: unranged })).columns;
		expect(columns).toEqual([period(LAST_QUARTER), ENGLISH.drillNowHead]);
	});

	it("opens a row's own row of this period, with the value it is of", () => {
		expect(opensOf(slopeProps(compared))).toEqual([
			["Capital", { row: 1, entry: "m1" }],
			["Lake", { row: 2, entry: "m1" }],
			["South", { row: 3, entry: "m1" }],
			["North", { row: 0, entry: "m1" }],
			["Far", { row: 4, entry: "m1" }],
		]);
	});

	it("opens a row's row on a click, as the drill is asked to", () => {
		const props = slopeProps(compared);
		const scene = planOf(props, "slope")?.draw(ENV);
		const lake = scene?.hover?.stops.find((stop) => stop.title === "Lake")?.items.at(-1);
		render(<SlopeTile {...props} />);
		fireEvent.click(screen.getByRole("group"), { clientX: lake?.x, clientY: lake?.y });
		expect(props.drill.opened).toEqual([[2, "m1"]]);
	});

	it("offers to open a row only where its row opens: never one the server sealed closed", () => {
		const sealed = sealedProps(compared, "slope", 2);
		expect(offered(sealed)).toEqual([
			["Capital", true],
			["Lake", false],
			["South", true],
			["North", true],
			["Far", true],
		]);
	});

	it("reads two values as then and now, each end named by its value", () => {
		const props = slopeProps(paired);
		const scene = planOf(props, "slope")?.draw(ENV);
		const rows = [
			{ key: '"North"', label: "North", from: 62_400, to: 44_100 },
			{ key: '"Capital"', label: "Capital", from: 36_500, to: 63_700 },
			{ key: '"Lake"', label: "Lake", from: 58_900, to: 61_200 },
		];
		const measure = { ...measureOf(NOW, props), label: "Revenue by region" };
		const options = { measure, fromLabel: THEN.label, toLabel: NOW.label };
		expect(scene).toEqual(slopeChart(rows, options, ENV));
		expect(opensOf(props)).toContainEqual(["North", { row: 0, entry: "m2" }]);
	});

	it("names a third value under the chart, which it does not draw", () => {
		const three = answer(
			[REGION, THEN, NOW, { ...REVENUE, id: "m4", label: "Revenue next quarter" }],
			[
				["North", 1, 2, 3],
				["Lake", 2, 1, 3],
			],
		);
		expect(drawnBy(slopeProps(three))).toMatchObject({
			drew: "slope",
			notDrawn: ["Revenue next quarter"],
		});
	});

	it("says the places are among the rows shown where a limit folded the rest into Other", () => {
		expect(drawnBy(slopeProps(pairedOther)).footnote).toMatch(AMONG);
		expect(opensOf(slopeProps(pairedOther))).toContainEqual(["Other", { row: 2, entry: "m2" }]);
	});

	it("says so where the answer was cut at the row cap, or the query keeps its top rows", () => {
		const truncated: TileAnswer = { ...paired, status: "truncated" };
		expect(drawnBy(slopeProps(truncated)).footnote).toMatch(AMONG);
		const main = { kind: "aggregate" as const, source: "account", measures: [], limit: 10 };
		expect(drawnBy(slopeProps(paired, { queries: { main } })).footnote).toMatch(AMONG);
		expect(drawnBy(slopeProps(paired)).footnote).toBeUndefined();
	});

	it("draws one value with no period to compare with as bars, and says what a slope needs", () => {
		const one = answer(
			[REGION, REVENUE],
			[
				["North", 4],
				["Lake", 9],
			],
		);
		const { drew, footnote } = drawnBy(slopeProps(one));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/A slope chart needs a period to compare with, or two values/u);
	});

	it("draws two values in different units as bars, and says why", () => {
		const mixed = answer([REGION, REVENUE, SEATS], [["North", 4, 2]]);
		const { drew, footnote } = drawnBy(slopeProps(mixed));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/must be in one unit/u);
	});

	it("draws an answer over time as columns, and says a slope has no time axis", () => {
		const { drew, footnote } = drawnBy(slopeProps(weekly));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/no time axis/u);
	});

	it("draws values with no field to group by as bars, and says it needs one", () => {
		const { drew, footnote } = drawnBy(slopeProps(answer([THEN, NOW], [[4, 10]])));
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/needs one field to group by/u);
	});

	it("says it has no data when no row has a value, and draws no chart", () => {
		const none = answer(
			[REGION, THEN, NOW],
			[
				["North", null, null],
				["Lake", null, null],
			],
		);
		expect(drawnBy(slopeProps(none)).empty).toBe(true);
		const { container } = render(<SlopeTile {...slopeProps(none)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
	});

	it("is as tall as its rows ask, on a dashboard that sizes tiles by what they hold", () => {
		const { container } = render(<SlopeTile {...slopeProps(compared)} fit />);
		expect(fitOf(container)).toBe("content");
	});

	it("names its picture to a screen reader as a slope chart", () => {
		const { container } = render(<SlopeTile {...slopeProps(compared)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Revenue by region", kind: "slope", points: 5 }),
		);
	});
});
