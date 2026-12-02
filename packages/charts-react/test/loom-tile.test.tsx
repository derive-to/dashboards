import { type HoverStop, loomChart, type Scene } from "@derive-to/dashboards-charts";
import type { ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, seriesSlots, type TileRendererProps } from "@derive-to/dashboards-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { CHARTS_RENDERERS, LoomTile } from "../src/index";
import { answerLinks } from "../src/plan-links";
import { selectOf } from "../src/tiles";
import {
	answer,
	HOURS,
	openOf,
	type Plan,
	planOf,
	sealedProps,
	tileEnv,
	tileProps,
	time,
	WEEK,
} from "./answer-parts";
import { byStatus, weekly } from "./answers";
import { fakeDrill, stubResizeObserver } from "./stubs";

// The loom tile: from each of these, how much went to each of those, in one step. What it draws
// of the answer it takes (two fields, from and to, and a value that adds up), how one thing on
// both sides wears one colour, its two words over the sides, what it draws instead of a shape it
// cannot read and what it says of it, and which row a click on a ribbon opens.

const SIZE = { width: 560, height: 420 };
const ENV = tileEnv(SIZE);

beforeAll(() => {
	stubResizeObserver(SIZE.width, SIZE.height);
});
afterEach(cleanup);

const BEFORE: ResultColumn = {
	id: "d1",
	role: "dimension",
	label: "Plan last year",
	type: "string",
	member: "account.planLastYear",
};
const AFTER: ResultColumn = {
	id: "d2",
	role: "dimension",
	label: "Plan this year",
	type: "string",
	member: "account.planThisYear",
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

/** Accounts by plan last year and this year: most stayed, some moved each way. */
const moves = answer(
	[BEFORE, AFTER, ACCOUNTS],
	[
		["Starter", "Starter", 50],
		["Starter", "Team", 30],
		["Team", "Starter", 12],
		["Team", "Team", 40],
		["Team", "Business", 8],
		["Business", "Business", 20],
	],
);

/** Eight plans, each keeping most and passing some on: more things than the palette has colours. */
const EIGHT = Array.from({ length: 8 }, (_v, i) => `Plan ${String(i + 1)}`);
const manyPlans = answer(
	[BEFORE, AFTER, ACCOUNTS],
	EIGHT.flatMap((name, i) => [
		[name, name, 80 - i * 8],
		[name, EIGHT[(i + 1) % 8] ?? "", 20 - i * 2],
	]),
);

/** A loom tile's props for an answer, with the widget's display options and a drill. */
function loomProps(of: TileAnswer, display: Record<string, unknown> = {}) {
	const drill = fakeDrill();
	return {
		...tileProps(of, "loom", drill),
		drill,
		widget: { kind: "loom", title: "Plans", queries: {}, display },
	};
}

/** The tile's answer read as links. */
function linksOf(props: TileRendererProps) {
	const read = answerLinks(props);
	if (read === undefined) throw new Error("Not read as links.");
	return read;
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

/** What a loom tile draws of an answer: its kind, its scene, and what it leaves out. */
function drawnBy(of: TileAnswer, display: Record<string, unknown> = {}) {
	const plan = planOf(loomProps(of, display), "loom");
	const scene = plan?.draw(ENV);
	return { ...plannedOf(plan), scene, ...saidOf(scene) };
}

/** Whether every place is one of the palette's six. */
const inPalette = (slots: readonly (number | undefined)[]) =>
	slots.every((slot) => slot !== undefined && slot >= 0 && slot < 6);

/** The rows each stop opens, by its key: one row for all its values, or none. */
function opensOf(props: TileRendererProps) {
	const plan = planOf(props, "loom");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const opened = (stop: HoverStop) =>
		stop.items.map((item) => (plan === undefined ? "no plan" : openOf(plan, stop, item)));
	return stops.map((stop) => [
		stop.title,
		[...new Set(opened(stop).map((at) => (at === undefined ? "none" : JSON.stringify(at))))],
	]);
}

/** The colour each piece of a thing wears, on the side that sends and the side that receives. */
const coloursOf = (scene: Scene | undefined, title: string) =>
	(scene?.hover?.stops ?? [])
		.filter((stop) => stop.title === title)
		.map((stop) => stop.items[0]?.color);

/** Whether each stop offers to open, under a tile's drill: some value of it is selectable. */
function offered(props: TileRendererProps) {
	const plan = planOf(props, "loom");
	const stops = plan?.draw(ENV).hover?.stops ?? [];
	const { selectable } = plan === undefined ? { selectable: undefined } : selectOf(props, plan);
	return stops.map((stop) => [
		stop.title,
		stop.items.some((item) => selectable?.(stop, item) === true),
	]);
}

/** How a tile's chart box says what sizes it: `content` when it is as tall as its chart asks. */
const fitOf = (container: HTMLElement) =>
	container.querySelector<HTMLElement>(".dd-chart")?.dataset.fit;

function filteredLoom() {
	const slots = seriesSlots();
	const sender = "I found a better value for my money";
	const senders = [sender, "B", "C", "D", "E", "F", "G"];
	const receivers = ["Saved", "Left", "Paused"];
	const draw = (names: string[]) => {
		const rows = names.flatMap((from) =>
			receivers.map((to) => [from, to, from === sender ? 64 : 6]),
		);
		const props = { ...loomProps(answer([BEFORE, AFTER, ACCOUNTS], rows)), slots };
		return planOf(props, "loom")?.draw(tileEnv({ width: 470, height: 400 }));
	};
	const full = draw(senders);
	const filtered = draw([sender]);
	const colors = (scene: Scene | undefined) => receivers.flatMap((name) => coloursOf(scene, name));
	const labels = full?.nodes.flatMap((node) =>
		node.kind === "text" && node.part === "name" ? [node.text] : [],
	);
	return { full, filtered, colors, labels, sender };
}

describe("a loom tile", () => {
	it("keeps all receiver colours when a 470px loom is filtered from seven senders to one", () => {
		const { full, filtered, colors, labels, sender } = filteredLoom();
		expect(new Set(colors(full)).size).toBe(3);
		expect(colors(filtered)).toEqual(colors(full));
		expect(labels?.join(" ")).toContain(sender);
		expect(full?.plot?.height).toBeGreaterThan(300);
		expect(filtered?.plot?.height).toBeGreaterThan(300);
	});

	it("is a kind the charts draw", () => {
		expect(CHARTS_RENDERERS.loom).toBe(LoomTile);
	});

	it("draws two fields and a value that adds up as two half rings, a ribbon for every row", () => {
		const { drew, titles, notDrawn, empty, natural } = drawnBy(moves);
		expect([drew, notDrawn, empty, natural]).toEqual(["loom", [], false, true]);
		// What stayed is a ribbon to itself here, and a move each way is two ribbons.
		expect(titles).toEqual(
			expect.arrayContaining([
				"Starter to Starter",
				"Starter to Team",
				"Team to Starter",
				"Team to Team",
				"Team to Business",
				"Business to Business",
			]),
		);
	});

	it("is one thing on both sides: a piece on each, in one colour", () => {
		const { scene, titles } = drawnBy(moves);
		expect(titles.filter((title) => title === "Team")).toEqual(["Team", "Team"]);
		const [left, right] = coloursOf(scene, "Team");
		expect(left).toBeDefined();
		expect(left).toBe(right);
		expect(coloursOf(scene, "Starter")[0]).not.toBe(left);
		// Listed in the order the loom puts them by itself: by what each sends, largest first.
		expect(linksOf(loomProps(moves)).data.nodes.map((node) => node.label)).toEqual([
			"Starter",
			"Team",
			"Business",
		]);
	});

	it("names its sides by its two fields, or by the widget's words (display.fromLabel, display.toLabel)", () => {
		const read = linksOf(loomProps(moves));
		const own = drawnBy(moves).scene;
		const asked = drawnBy(moves, { fromLabel: "Last year", toLabel: "This year" }).scene;
		const chart = (fromLabel: string, toLabel: string) =>
			JSON.stringify(loomChart(read.data, { measure: read.measure, fromLabel, toLabel }, ENV));
		expect(JSON.stringify(own)).toBe(chart("Plan last year", "Plan this year"));
		expect(JSON.stringify(asked)).toBe(chart("Last year", "This year"));
		expect(JSON.stringify(drawnBy(moves, { fromLabel: "", toLabel: "" }).scene)).toBe(
			JSON.stringify(loomChart(read.data, { measure: read.measure }, ENV)),
		);
	});

	it("opens a ribbon's row, a ribbon to itself among them, and nothing for a piece on either side", () => {
		const opens = opensOf(loomProps(moves));
		const of = (title: string) => opens.filter(([named]) => named === title).map(([, at]) => at);
		expect(of("Starter to Starter")).toEqual([[JSON.stringify({ row: 0, entry: "m1" })]]);
		expect(of("Team to Starter")).toEqual([[JSON.stringify({ row: 2, entry: "m1" })]]);
		expect(of("Team")).toEqual([["none"], ["none"]]);
	});

	it("opens a ribbon's row on a click, as the drill is asked to", () => {
		const props = loomProps(moves);
		const scene = planOf(props, "loom")?.draw(ENV);
		const ribbon = scene?.hover?.stops.find((stop) => stop.title === "Team to Starter")?.items[0];
		render(<LoomTile {...props} />);
		fireEvent.click(screen.getByRole("group"), { clientX: ribbon?.x, clientY: ribbon?.y });
		expect(props.drill.opened).toEqual([[2, "m1"]]);
	});

	it("offers to open a ribbon only where its row opens: never one the server sealed closed", () => {
		const offers = new Map(offered(sealedProps(moves, "loom", 1)).map(([t, o]) => [t, o]));
		expect([offers.get("Starter to Team"), offers.get("Team to Team"), offers.get("Team")]).toEqual(
			[false, true, false],
		);
	});

	it("keeps more things than the palette has colours within it, one colour each side", () => {
		const { data } = linksOf(loomProps(manyPlans));
		expect(data.nodes).toHaveLength(8);
		expect(inPalette(data.nodes.map((node) => node.slot))).toBe(true);
		const { drew, scene } = drawnBy(manyPlans);
		expect(drew).toBe("loom");
		const [left, right] = coloursOf(scene, "Plan 1");
		expect(left).toBe(right);
	});

	it("draws the first of several values and names the others under it", () => {
		const both = answer(
			[BEFORE, AFTER, ACCOUNTS, HOURS],
			[
				["Starter", "Team", 30, 4],
				["Team", "Starter", 12, 2],
			],
		);
		expect([drawnBy(both).drew, drawnBy(both).notDrawn]).toEqual(["loom", ["Hours"]]);
	});

	it("lets the chart say a value that does not add up has no whole to cut, and opens nothing", () => {
		const rates = answer([BEFORE, AFTER, SHARE], [["Starter", "Team", 0.3]]);
		const { drew, titles, scene } = drawnBy(rates);
		expect([drew, titles]).toEqual(["loom", []]);
		expect(scene?.summary).toMatch(/add up/u);
	});

	it("draws one field as bars, and says what a loom needs under them", () => {
		const { drew, footnote } = drawnBy(byStatus);
		expect(drew).toBe("bar");
		expect(footnote).toMatch(/A loom needs two fields to group by/u);
	});

	it("draws an answer over time as columns, and says a loom has no time axis", () => {
		const timed = answer(
			[WEEK, BEFORE, AFTER, ACCOUNTS],
			[
				["2026-11-09", "Starter", "Team", 3],
				["2026-11-16", "Team", "Starter", 2],
			],
			{ time },
		);
		expect([drawnBy(weekly).drew, drawnBy(timed).drew]).toEqual(["bar", "bar"]);
		expect(drawnBy(timed).footnote).toMatch(/A loom has no time axis/u);
	});

	it("says it has no data when no link has a value, and draws no chart", () => {
		const none = answer([BEFORE, AFTER, ACCOUNTS], [["Starter", "Team", null]]);
		expect(drawnBy(none).empty).toBe(true);
		const { container } = render(<LoomTile {...loomProps(none)} />);
		expect(container.querySelector(".dd-tile-state")?.textContent).toBe(ENGLISH.noData);
	});

	it("is as tall as its halves ask, on a dashboard that sizes tiles by what they hold", () => {
		const { container } = render(<LoomTile {...loomProps(moves)} fit />);
		expect(fitOf(container)).toBe("content");
	});

	it("names its picture to a screen reader as a loom", () => {
		const { container } = render(<LoomTile {...loomProps(moves)} />);
		expect(container.querySelector("caption")?.textContent).toBe(
			ENGLISH.chartTable({ title: "Plans", kind: "loom", points: 6 }),
		);
	});
});
