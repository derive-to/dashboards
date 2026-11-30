import { chordChart, type HoverStop, type Scene } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { measureOf } from "../src/from-answer";
import { CHARTS_RENDERERS, ChordTile } from "../src/index";
import { answerLinks } from "../src/plan-links";
import { selectOf } from "../src/tiles";
import {
	answer,
	HOURS,
	openOf,
	type Plan,
	planOf,
	receipt,
	sealedProps,
	tileEnv,
	tileProps,
	time,
	WEEK,
} from "./answer-parts";
import { byStatus, weekly } from "./answers";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The chord tile: among a few things, how much moved from each to each other. What it draws of
// the answer it takes (two fields, from and to, and a value that adds up), how one thing on both
// sides is one piece of one colour, what it draws instead of a shape it cannot read and what it
// says of it, and which row a click on a ribbon opens.

const SIZE = { width: 520, height: 420 };
const ENV = tileEnv(SIZE);

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const BEFORE: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Plan before",
	type: "string",
	member: "account.planBefore",
};
const AFTER: ResultColumn = {
	id: "d2",
	role: "dimension",
	label: "Plan after",
	type: "string",
	member: "account.planAfter",
};
const REGION: ResultColumn = {
	id: "d3",
	role: "dimension",
	label: "Region",
	type: "string",
	member: "account.region",
};
const ACCOUNTS: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Accounts",
	type: "int",
	additive: true,
};
const SHARE: ResultColumn = {
	id: "m4",
	role: "measure",
	label: "Share kept",
	type: "float",
	format: "percent",
	fraction: true,
	additive: false,
};

/** Accounts by plan before and plan after: a move each way between two plans, and one that stayed. */
const moves = answer(
	[BEFORE, AFTER, ACCOUNTS],
	[
		["Starter", "Team", 30],
		["Team", "Starter", 12],
		["Team", "Business", 8],
		["Starter", "Starter", 50],
		["Business", "Team", 5],
	],
);

/** Moves with a plan of no value and an Other the query's limit made, each on both sides. */
const withMarks = answer(
	[BEFORE, AFTER, ACCOUNTS],
	[
		["Starter", "Team", 30],
		[null, "Team", 6],
		["Team", null, 4],
		[{ mark: "other" }, "Starter", 9],
		["Starter", { mark: "other" }, 7],
		[{ mark: "other" }, { mark: "other" }, 3],
	],
);

/** Nine regions, each sending to the next two round: more things than the palette has colours. */
const NINE = Array.from({ length: 9 }, (_v, i) => `Region ${String(i + 1)}`);
const manyRegions = answer(
	[BEFORE, AFTER, ACCOUNTS],
	NINE.flatMap((name, i) => [
		[name, NINE[(i + 1) % 9] ?? "", 90 - i * 9],
		[name, NINE[(i + 2) % 9] ?? "", 40 - i * 4],
	]),
);

/** The query's own Other, a cell a limit folds the rest of a field into. */
const OTHER = { mark: "other" } as const;

/** Many regions and the query's own Other, at a size where the chart folds the smallest into it. */
const manyWithOther = answer(
	[BEFORE, AFTER, ACCOUNTS],
	[
		...Array.from({ length: 24 }, (_v, i) => [`Region ${String(i + 1)}`, OTHER, 100 - i * 4]),
		[OTHER, "Region 1", 80],
	],
);

/** A chord tile's props for an answer, with the widget's display options and a drill. */
function chordProps(of: TileAnswer, display: Record<string, unknown> = {}) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "chord", drill),
		drill,
		widget: { kind: "chord", title: "Moves", queries: {}, display },
	};
}

/** The rows each stop opens, by its title: one row for all its values, or none. */
function opensOf(props: TileRendererProps, env = ENV) {
	const plan = planOf(props, "chord");
	const stops = plan?.draw(env).hover?.stops ?? [];
	const opened = (stop: HoverStop) =>
		stop.items.map((item) => (plan === undefined ? "no plan" : openOf(plan, stop, item)));
	return Object.fromEntries(
		stops.map((stop) => [
			stop.title,
			[...new Set(opened(stop).map((at) => (at === undefined ? "none" : JSON.stringify(at))))],
		]),
	);
}

/** What a plan says of what it draws. */
const plannedOf = (plan: Plan | undefined) => ({
	drew: plan?.drew,
	notDrawn: plan?.notDrawn,
	empty: plan?.empty,
	natural: plan?.natural,
});

/** What a scene says: the title of each stop, and its note. */
const saidOf = (scene: Scene | undefined) => ({
	titles: (scene?.hover?.stops ?? []).map((stop) => stop.title),
	footnote: scene?.footnote,
});

/** What a chord tile draws of an answer: its kind, its scene, and what it leaves out. */
function drawnBy(of: TileAnswer, display: Record<string, unknown> = {}) {
	const plan = planOf(chordProps(of, display), "chord");
	const scene = plan?.draw(ENV);
	return { ...plannedOf(plan), scene, ...saidOf(scene) };
}

/** How many things the chart folded into Other. */
const foldedOf = (scene: Scene | undefined) => scene?.left?.length ?? 0;

/** Whether every place is one of the palette's six. */
const inPalette = (slots: readonly (number | undefined)[]) =>
	slots.every((slot) => slot !== undefined && slot >= 0 && slot < 6);

/** The colour a piece of a thing wears, from the totals its stop says. */
const colourOf = (scene: Scene | undefined, title: string) =>
	scene?.hover?.stops.find((stop) => stop.title === title && stop.items[0]?.key === "sent")
		?.items[0]?.color;

/** The cell of the reader's table at a row and a column, by their names. */
function cellOf(scene: Scene | undefined, from: string, to: string) {
	const matrix = scene?.hover?.matrix;
	const row = matrix?.rows.findIndex((one) => one.label === from) ?? -1;
	const column = matrix?.columns.findIndex((one) => one.label === to) ?? -1;
	return matrix?.cell?.(row, column);
}

/** Whether each stop offers to open, under a tile's drill: some value of it is selectable. */
function offered(props: TileRendererProps) {
	const plan = planOf(props, "chord");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return Object.fromEntries(
		stops.map((stop) => [stop.title, stop.items.some((item) => selectable?.(stop, item) === true)]),
	);
}

/** The tile's answer read as links. */
function linksOf(of: TileAnswer) {
	const read = answerLinks(chordProps(of));
	if (read === undefined) throw new Error("Not read as links.");
	return read;
}

/** The node of the reader's data for a thing, by its name. */
const nodeNamed = (of: TileAnswer, label: string) =>
	linksOf(of).data.nodes.filter((node) => node.label === label);

/** How a tile's chart box says what sizes it: `content` when it is as tall as its chart asks. */
const fitOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".dd-chart")?.dataset.fit;

describe("a chord tile", () => {
	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.chord).toBe(ChordTile);
	});

	it("draws two fields and a value that adds up as a ring, a ribbon each way between two things", () => {
		const { drew, titles, notDrawn, empty, natural } = drawnBy(moves);
		expect([drew, notDrawn, empty, natural]).toEqual(["chord", [], false, true]);
		expect(titles).toEqual(
			expect.arrayContaining([
				"Starter",
				"Team",
				"Business",
				"Starter to Team",
				"Team to Starter",
				"Team to Business",
				"Business to Team",
			]),
		);
	});

	it("is one piece for one thing, whichever side it is on, though the two fields are not one", () => {
		const { titles } = drawnBy(moves);
		expect(titles.filter((title) => title === "Team")).toEqual(["Team"]);
		expect(nodeNamed(moves, "Team")).toHaveLength(1);
	});

	it("hands the chart a link each way and a link from a thing to itself, which it says in its table", () => {
		const { data, measure } = linksOf(moves);
		expect(data.links).toHaveLength(5);
		expect(measure.label).toBe(measureOf(ACCOUNTS, chordProps(moves)).label);
		const { scene } = drawnBy(moves);
		expect(cellOf(scene, "Starter", "Starter")).toBe("50");
		// The scene as the chart draws these links, its table's cells (functions) aside.
		expect(JSON.stringify(scene)).toBe(JSON.stringify(chordChart(data, { measure }, ENV)));
	});

	it("makes a cell of no value one thing, and Other one thing, on both sides", () => {
		const { data } = linksOf(withMarks);
		const keys = data.nodes.map((node) => node.key);
		expect(new Set(keys).size).toBe(keys.length);
		expect(nodeNamed(withMarks, ENGLISH.noValue)).toHaveLength(1);
		expect(nodeNamed(withMarks, ENGLISH.other)).toEqual([expect.objectContaining({ other: true })]);
		const { titles } = drawnBy(withMarks);
		expect(titles.filter((title) => title === ENGLISH.other)).toHaveLength(1);
		expect(titles.filter((title) => title === ENGLISH.noValue)).toHaveLength(1);
	});

	it("gives each thing one colour, its place in the dashboard's book within the palette", () => {
		const { data } = linksOf(manyRegions);
		const slots = data.nodes.map((node) => node.slot);
		expect(slots).toHaveLength(9);
		expect(inPalette(slots)).toBe(true);
		expect(new Set(slots).size).toBe(6);
		const { drew, scene } = drawnBy(manyRegions);
		expect(drew).toBe("chord");
		expect(colourOf(scene, "Region 1")).toBeDefined();
	});

	it("opens a ribbon's row, and nothing for a piece of the ring", () => {
		const opens = opensOf(chordProps(moves));
		expect(opens["Starter to Team"]).toEqual([JSON.stringify({ row: 0, entry: "m1" })]);
		expect(opens["Team to Starter"]).toEqual([JSON.stringify({ row: 1, entry: "m1" })]);
		expect(opens["Business to Team"]).toEqual([JSON.stringify({ row: 4, entry: "m1" })]);
		expect(opens["Team"]).toEqual(["none"]);
	});

	it("opens a ribbon's row on a click, as the drill is asked to", () => {
		const props = chordProps(moves);
		const scene = planOf(props, "chord")?.draw(ENV);
		const ribbon = scene?.hover?.stops.find((stop) => stop.title === "Starter to Team")?.items[0];
		render(<ChordTile {...props} />);
		fireEvent.click(screen.getByRole("group"), { clientX: ribbon?.x, clientY: ribbon?.y });
		expect(props.drill.opened).toEqual([[0, "m1"]]);
	});

	it("offers to open a ribbon only where its row opens: never one the server sealed closed", () => {
		const offers = offered(sealedProps(moves, "chord", 0));
		expect([offers["Starter to Team"], offers["Team to Starter"], offers["Team"]]).toEqual([
			false,
			true,
			false,
		]);
	});

	it("opens a ribbon of the query's own Other, a row of the answer", () => {
		const opens = opensOf(chordProps(withMarks));
		expect(opens[`${ENGLISH.other} to Starter`]).toEqual([JSON.stringify({ row: 3, entry: "m1" })]);
	});

	it("opens nothing for a ribbon into an Other that holds what the chart folded into it", () => {
		const small = tileEnv({ width: 260, height: 220 });
		const scene = planOf(chordProps(manyWithOther), "chord")?.draw(small);
		expect(foldedOf(scene)).toBeGreaterThan(0);
		const opens = opensOf(chordProps(manyWithOther), small);
		const toOther = Object.entries(opens).filter(([title]) => / to \u2068?Other/u.test(title));
		expect(toOther.length).toBeGreaterThan(0);
		expect(toOther.map(([, rows]) => rows)).toEqual(toOther.map(() => ["none"]));
	});

	it("draws the first of several values and names the others under the ring", () => {
		const both = answer(
			[BEFORE, AFTER, ACCOUNTS, HOURS],
			[
				["Starter", "Team", 30, 4],
				["Team", "Starter", 12, 2],
			],
		);
		const { drew, notDrawn } = drawnBy(both);
		expect([drew, notDrawn]).toEqual(["chord", ["Hours"]]);
	});

	it("lets the chart say a value that does not add up has no whole to cut, and opens nothing", () => {
		const rates = answer(
			[BEFORE, AFTER, SHARE],
			[
				["Starter", "Team", 0.3],
				["Team", "Starter", 0.1],
			],
		);
		const { drew, titles, scene } = drawnBy(rates);
		expect([drew, titles]).toEqual(["chord", []]);
		expect(scene?.summary).toMatch(/add up/u);
	});

	it("draws one field as bars, and says what a chord diagram needs under them", () => {
		const { drew, footnote } = drawnBy(byStatus);
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/A chord diagram needs two fields to group by/u);
	});

	it("draws three fields as bars, and says what a chord diagram needs under them", () => {
		const three = answer([BEFORE, AFTER, REGION, ACCOUNTS], [["Starter", "Team", "North", 3]]);
		const { drew, footnote } = drawnBy(three);
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/A chord diagram needs two fields to group by/u);
	});

	it("draws an answer over time as columns, and says a chord diagram has no time axis", () => {
		expect(drawnBy(weekly).drew).toBe("bar");
		expect(drawnBy(weekly).footnote).toMatch(/no time axis/u);
		const timed = answer(
			[WEEK, BEFORE, AFTER, ACCOUNTS],
			[
				["2026-11-09", "Starter", "Team", 3],
				["2026-11-16", "Team", "Starter", 2],
			],
			{ time },
		);
		expect(drawnBy(timed).footnote).toMatch(/no time axis/u);
	});

	it("says it has no data when no link has a value, and draws no chart", () => {
		const none = answer(
			[BEFORE, AFTER, ACCOUNTS],
			[
				["Starter", "Team", null],
				["Team", "Starter", null],
			],
			{ receipt },
		);
		expect(drawnBy(none).empty).toBe(true);
		const { container } = render(<ChordTile {...chordProps(none)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
	});

	it("is as tall as its ring asks, on a dashboard that sizes tiles by what they hold", () => {
		const { container } = render(<ChordTile {...chordProps(moves)} fit />);
		expect(fitOf(container)).toBe("content");
	});

	it("names its picture to a screen reader as a chord diagram", () => {
		const { container } = render(<ChordTile {...chordProps(moves)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Moves", kind: "chord", points: 5 }),
		);
	});
});
