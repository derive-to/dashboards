import { type HoverStop, type Scene, scatterChart } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, seriesSlots, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHARTS_RENDERERS, measureOf, ScatterTile } from "../src/index";
import { selectOf } from "../src/tiles";
import {
	answer,
	openOf,
	planOf,
	sealedProps,
	TASKS,
	tileEnv,
	tileProps,
	time,
	WEEK,
} from "./answer-parts";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The scatter tile: a dot for each record, placed by two values. A row of the answer is a
// record (the query groups by a key field), a second field its group, a third value its size.
// What it draws of each shape of answer it takes, what it does with one it cannot read as
// records, each display option and what it says of one it cannot draw, and which row a click on
// a dot opens.

const SIZE = { width: 480, height: 280 };
const ENV = tileEnv(SIZE);
const FORMAT = { locale: "en-US", messages: ENGLISH };

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const dimension = (id: string, label: string): ResultColumn => ({
	id,
	role: "dimension",
	label,
	type: "string",
	member: `account.${id}`,
});
const ACCOUNT = dimension("d1", "Account");
const PLAN = dimension("d2", "Plan");
const LOGO = dimension("d3", "Logo");
const REGION = dimension("d4", "Region");
const SEATS: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Seats",
	type: "int",
	additive: true,
};
const USE: ResultColumn = {
	id: "m2",
	role: "measure",
	label: "Weekly use",
	type: "float",
	format: "percent",
	fraction: true,
	additive: false,
};
const MRR: ResultColumn = {
	id: "m3",
	role: "measure",
	label: "MRR",
	type: "decimal",
	unit: "USD",
	additive: true,
};
const TICKETS: ResultColumn = {
	id: "m4",
	role: "measure",
	label: "Tickets",
	type: "int",
	additive: true,
};
const calc = (id: string, label: string, like: ResultColumn): ResultColumn => ({
	...like,
	id,
	role: "calc",
	label,
});
/** A level on seats, the same in every row: a calc of a constant. */
const SEATS_GOAL = calc("c1", "Seat target", SEATS);
/** A level on use, the same in every row. */
const USE_GOAL = calc("c2", "Use target", USE);

/** Accounts by seats and weekly use. */
const accounts = answer(
	[ACCOUNT, SEATS, USE],
	[
		["Amber Labs", 40, 0.82],
		["Birch Works", 12, 0.35],
		["Cedar Co", 25, 0.6],
		["Delta Studio", 5, null],
	],
);

/** The accounts by plan, sized by MRR. */
const byPlan = answer(
	[ACCOUNT, PLAN, SEATS, USE, MRR],
	[
		["Amber Labs", "Pro", 40, 0.82, { t: "decimal", v: "4800" }],
		["Birch Works", "Pro", 12, 0.35, { t: "decimal", v: "2100" }],
		["Cedar Co", "Starter", 25, 0.6, { t: "decimal", v: "900" }],
		["Delta Studio", "Starter", 5, 0.2, { t: "decimal", v: "180" }],
	],
);

/** The accounts with each one's logo, and the levels that part the plot in four. */
const withLevels = answer(
	[ACCOUNT, LOGO, SEATS, USE, SEATS_GOAL, USE_GOAL],
	[
		["Amber Labs", "https://example.com/amber.png", 40, 0.82, 20, 0.5],
		["Birch Works", "https://example.com/birch.png", 12, 0.35, 20, 0.5],
		["Cedar Co", null, 25, 0.6, 20, 0.5],
		["Delta Studio", "https://example.com/delta.png", 5, 0.2, 20, 0.5],
	],
);

/** Accounts in eight plans, more than the palette has colours. */
const eightPlans = answer(
	[ACCOUNT, PLAN, SEATS, USE],
	Array.from({ length: 16 }, (_, at) => [
		`account ${String(at)}`,
		`plan ${String(at % 8)}`,
		5 + at,
		(at % 10) / 10,
	]),
);

/** A scatter tile's props for an answer, with the widget's display options and a drill. */
function scatterProps(of: TileAnswer, display: Record<string, unknown> = {}) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "scatter", drill),
		drill,
		widget: { kind: "scatter", title: "Accounts", queries: {}, display },
	};
}

/** What a scatter tile draws of an answer: its kind, its scene, its words, and the row each dot opens. */
function drawnBy(of: TileAnswer, display: Record<string, unknown> = {}) {
	const plan = planOf(scatterProps(of, display), "scatter");
	const scene = plan?.draw(ENV);
	const stops = scene?.hover?.stops ?? [];
	const opened = (stop: HoverStop) =>
		stop.items.map((item) => (plan === undefined ? "no plan" : openOf(plan, stop, item)));
	return {
		drew: plan?.drew,
		scene,
		opens: stops.map((stop) => [
			stop.title,
			...new Set(opened(stop).map((o) => JSON.stringify(o))),
		]),
		notDrawn: plan?.notDrawn,
		empty: plan?.empty,
		natural: plan?.natural,
	};
}

/** The scatter the chart draws of these points with these options, at the tile's size. */
const chartOf = (points: Parameters<typeof scatterChart>[0], options: object) =>
	scatterChart(points, { x: measureOf(SEATS, FORMAT), y: measureOf(USE, FORMAT), ...options }, ENV);

/** What the tile writes under its chart. */
const footnoteOf = (scene: Scene | undefined) => scene?.footnote ?? "";

/** Whether each dot offers to open, under a tile's drill. */
function offered(props: TileRendererProps) {
	const plan = planOf(props, "scatter");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return stops.map((stop) => [
		stop.title,
		stop.items.some((item) => selectable?.(stop, item) === true),
	]);
}

/** The fill of each dot, by its name. */
const dotColours = (scene: Scene | undefined) =>
	new Map((scene?.hover?.stops ?? []).map((stop) => [stop.title, stop.items[0]?.color]));

/** The row an opening written as JSON names; none for no opening or one that names no row. */
function rowOf(written: string | undefined): unknown {
	const opened: unknown = JSON.parse(written ?? "null");
	return typeof opened === "object" && opened !== null && "row" in opened ? opened.row : undefined;
}

/** The row each dot opens, by its name, of what a tile draws. */
const rowsOpened = (opens: readonly (readonly string[])[]) =>
	opens.map(([title, row]) => [title, rowOf(row)]);

/** The address of each picture a scene draws, in order. */
const picturesOf = (scene: Scene | undefined) =>
	(scene?.nodes ?? []).flatMap((node) => (node.kind === "image" ? [node.href] : [])).toSorted();

/** The words a scene writes that match a pattern. */
const textsMatching = (scene: Scene | undefined, pattern: RegExp) =>
	(scene?.nodes ?? []).flatMap((node) =>
		node.kind === "text" && pattern.test(node.text) ? [node.text] : [],
	);

/** How a tile's chart box says what sizes it: `content` when it is as tall as its chart asks. */
const fitOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".dd-chart")?.dataset.fit;

/** The accounts' points, as the tile gives them to the chart. */
const ACCOUNT_POINTS = [
	{ key: '"Amber Labs"', label: "Amber Labs", x: 40, y: 0.82 },
	{ key: '"Birch Works"', label: "Birch Works", x: 12, y: 0.35 },
	{ key: '"Cedar Co"', label: "Cedar Co", x: 25, y: 0.6 },
	{ key: '"Delta Studio"', label: "Delta Studio", x: 5, y: null },
];

describe("a scatter tile", () => {
	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.scatter).toBe(ScatterTile);
	});

	it("draws a dot for each record, its first value across and its second up", () => {
		const { drew, scene, notDrawn, empty } = drawnBy(accounts);
		expect([drew, notDrawn, empty]).toEqual(["scatter", [], false]);
		expect(scene).toEqual(chartOf(ACCOUNT_POINTS, {}));
	});

	it("opens a dot's own row, as the value across", () => {
		const { opens } = drawnBy(accounts);
		expect(opens).toEqual([
			["Amber Labs", JSON.stringify({ row: 0, entry: "m1" })],
			["Birch Works", JSON.stringify({ row: 1, entry: "m1" })],
			["Cedar Co", JSON.stringify({ row: 2, entry: "m1" })],
		]);
	});

	it("opens a dot's row on a click, as the drill is asked to", () => {
		const props = scatterProps(accounts);
		const stop = planOf(props, "scatter")
			?.draw(ENV)
			.hover?.stops.find((one) => one.title === "Cedar Co");
		render(<ScatterTile {...props} />);
		fireEvent.click(screen.getByRole("group"), { clientX: stop?.x, clientY: stop?.y });
		expect(props.drill.opened).toEqual([[2, "m1"]]);
	});

	it("offers to open a dot only where its row opens: never one the server sealed closed", () => {
		expect(offered(sealedProps(accounts, "scatter", 1))).toEqual([
			["Amber Labs", true],
			["Birch Works", false],
			["Cedar Co", true],
		]);
	});

	it("colours the dots by a second field and sizes them by a third value", () => {
		const { drew, scene, opens } = drawnBy(byPlan);
		expect(drew).toBe("scatter");
		expect(scene?.summary).toContain("MRR");
		const colours = dotColours(scene);
		expect(colours.get("Amber Labs")).toBe(colours.get("Birch Works"));
		expect(colours.get("Amber Labs")).not.toBe(colours.get("Cedar Co"));
		expect(rowsOpened(opens)).toEqual([
			["Amber Labs", 0],
			["Birch Works", 1],
			["Cedar Co", 2],
			["Delta Studio", 3],
		]);
	});

	it("keeps the groups' colours apart past the palette's sixth place", () => {
		const { drew, scene } = drawnBy(eightPlans);
		expect(drew).toBe("scatter");
		const colours = [0, 1, 2, 3, 4, 5].map((at) => dotColours(scene).get(`account ${String(at)}`));
		expect(new Set(colours).size).toBe(6);
	});

	it("keeps two groups apart whose places in the dashboard's book share a colour", () => {
		// The book places plan 6 seventh, past the palette, where plan 0's colour is.
		const slots = seriesSlots();
		planOf({ ...scatterProps(eightPlans), slots }, "scatter");
		const two = answer(
			[ACCOUNT, PLAN, SEATS, USE],
			[
				["Amber Labs", "plan 0", 40, 0.82],
				["Birch Works", "plan 6", 12, 0.35],
			],
		);
		const scene = planOf({ ...scatterProps(two), slots }, "scatter")?.draw(ENV);
		const colours = dotColours(scene);
		expect(colours.get("Amber Labs")).not.toBe(colours.get("Birch Works"));
	});

	it("names values past the third under the chart", () => {
		const four = answer(
			[ACCOUNT, SEATS, USE, MRR, TICKETS],
			[["Amber Labs", 40, 0.82, { t: "decimal", v: "4800" }, 3]],
		);
		const { drew, notDrawn } = drawnBy(four);
		expect([drew, notDrawn]).toEqual(["scatter", ["Tickets"]]);
	});

	it("draws one value by a field as bars, and says a scatter needs two", () => {
		const { drew, scene } = drawnBy(answer([ACCOUNT, SEATS], [["Amber Labs", 40]]));
		expect(drew).toBe("bar");
		expect(footnoteOf(scene)).toBe("A scatter plot needs two values: one across, one up.");
	});

	it("draws values with no field to group by as bars, and says it needs one", () => {
		const { drew, scene } = drawnBy(answer([SEATS, USE], [[40, 0.82]]));
		expect(drew).toBe("bar");
		expect(footnoteOf(scene)).toContain(
			"A scatter plot needs a field to group by: one dot for each record.",
		);
	});

	it("draws an answer over time as columns over time: a scatter has no time axis", () => {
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
		expect(footnoteOf(scene)).toBe(
			"A scatter plot has no time axis: it reads each record over the whole period.",
		);
	});

	it("draws an answer of three fields as a bar tile does, and says it is no list of records", () => {
		const three = answer(
			[ACCOUNT, PLAN, REGION, SEATS, USE],
			[["Amber Labs", "Pro", "North", 40, 0.82]],
		);
		const { drew, scene } = drawnBy(three);
		expect(drew).not.toBe("scatter");
		expect(footnoteOf(scene)).toContain(
			"A scatter plot needs at most two fields to group by: each record, then its group.",
		);
	});

	it("says it has no data when no record has a place, and draws no chart", () => {
		const none = answer(
			[ACCOUNT, SEATS, USE],
			[
				["Amber Labs", null, 0.5],
				["Birch Works", 3, null],
			],
		);
		expect(drawnBy(none).empty).toBe(true);
		const { container } = render(<ScatterTile {...scatterProps(none)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
	});

	it("names its picture to a screen reader as a scatter plot", () => {
		const { container } = render(<ScatterTile {...scatterProps(accounts)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Accounts", kind: "scatter", points: 4 }),
		);
	});
});

describe("a scatter tile's display options", () => {
	it("draws a fit the widget asks for (display.fit)", () => {
		expect(drawnBy(accounts, { fit: "line" }).scene).toEqual(
			chartOf(ACCOUNT_POINTS, { fit: "line" }),
		);
		expect(drawnBy(accounts, { fit: "smooth" }).scene).toEqual(
			chartOf(ACCOUNT_POINTS, { fit: "smooth" }),
		);
	});

	it("draws no fit of a word it does not know, and says so", () => {
		const { scene } = drawnBy(accounts, { fit: "curve" });
		expect(scene?.nodes).toEqual(chartOf(ACCOUNT_POINTS, {}).nodes);
		expect(footnoteOf(scene)).toBe(
			'No fit is drawn: "curve" is no fit; a fit is "line" or "smooth".',
		);
	});

	it("names the corners in reading order (display.corners), the first four", () => {
		const names = ["Grow", "Healthy", "At risk", "Small and busy"];
		const corners = { topLeft: "Grow", topRight: "Healthy", bottomLeft: "At risk" };
		expect(drawnBy(accounts, { corners: names.slice(0, 3) }).scene).toEqual(
			chartOf(ACCOUNT_POINTS, { corners }),
		);
		const five = drawnBy(accounts, { corners: [...names, "Extra"] }).scene;
		expect(five?.nodes).toEqual(
			chartOf(ACCOUNT_POINTS, { corners: { ...corners, bottomRight: "Small and busy" } }).nodes,
		);
		expect(footnoteOf(five)).toBe("Only the first four corner names are used.");
	});

	it("draws a plot for each group (display.panels), as tall as its panels ask", () => {
		const { scene, natural } = drawnBy(byPlan, { panels: true });
		expect(natural).toBe(true);
		expect(scene?.summary).toMatch(/2 panels/u);
		const { container } = render(<ScatterTile {...scatterProps(byPlan, { panels: true })} fit />);
		expect(fitOf(container)).toBe("content");
	});

	it("draws one plot when there is no group to part, and says so", () => {
		const { scene, natural } = drawnBy(accounts, { panels: true });
		expect(natural).toBeUndefined();
		expect(footnoteOf(scene)).toBe(
			"The points are in one plot: panels need a second field to group them by.",
		);
	});

	it("uses the host's words when panels need a grouping field", () => {
		const props = scatterProps(accounts, { panels: true });
		const note = "Ajoutez un champ de regroupement pour afficher plusieurs graphiques.";
		const messages = { ...props.messages, chartPanelsNeedGroup: note };
		expect(footnoteOf(planOf({ ...props, messages }, "scatter")?.draw(ENV))).toBe(note);
	});

	it("draws each point's picture from the field the widget names (display.image), never as a group", () => {
		const { drew, scene } = drawnBy(withLevels, { image: "d3" });
		expect(drew).toBe("scatter");
		expect(picturesOf(scene)).toEqual([
			"https://example.com/amber.png",
			"https://example.com/birch.png",
			"https://example.com/delta.png",
		]);
		// The logos are no group: every dot wears the chart's one colour.
		expect(new Set(dotColours(scene).values()).size).toBe(1);
	});

	it("draws no pictures from what is no field after the first, and says so", () => {
		expect(footnoteOf(drawnBy(accounts, { image: "logo" }).scene)).toBe(
			"No pictures are drawn: logo is not a field of the answer.",
		);
		expect(footnoteOf(drawnBy(accounts, { image: "d1" }).scene)).toBe(
			"No pictures are drawn: Account is what each point is.",
		);
	});

	it("parts the plot in four at the levels the widget names (display.across, display.up), and counts the corners", () => {
		const display = { image: "d3", across: "c1", up: "c2", corners: ["Grow", "Healthy"] };
		const { drew, scene, notDrawn, opens } = drawnBy(withLevels, display);
		expect([drew, notDrawn]).toEqual(["scatter", []]);
		expect(scene?.summary).toMatch(/Healthy/u);
		expect(footnoteOf(scene)).toBe("");
		// The levels are no values of a dot: each dot still opens its own row.
		expect(rowsOpened(opens)).toEqual([
			["Amber Labs", 0],
			["Birch Works", 1],
			["Cedar Co", 2],
			["Delta Studio", 3],
		]);
		expect(textsMatching(scene, /target/u).length).toBe(2);
	});

	it("draws no level of an entry that is not one value in every row, or is in another unit, and says so", () => {
		const uneven = answer(
			[ACCOUNT, SEATS, USE, SEATS_GOAL],
			[
				["Amber Labs", 40, 0.82, 20],
				["Birch Works", 12, 0.35, 30],
			],
		);
		expect(footnoteOf(drawnBy(uneven, { across: "c1" }).scene)).toBe(
			"Seat target is not drawn as a level of Seats: it is not one value in every row.",
		);
		const useGoal = answer(
			[ACCOUNT, SEATS, USE, USE_GOAL],
			[
				["Amber Labs", 40, 0.82, 0.5],
				["Birch Works", 12, 0.35, 0.5],
			],
		);
		expect(footnoteOf(drawnBy(useGoal, { across: "c2" }).scene)).toBe(
			"Use target is not drawn as a level of Seats: it is in another unit than Seats.",
		);
	});
});
