import {
	calendarChart,
	dumbbellChart,
	type Env,
	measure,
	type Scene,
	timeBuckets,
} from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Chart } from "../src/Chart";
import { stepHover, stepItem, stepStop } from "../src/keys";
import { planOf, tileEnv, tileProps } from "./answer-parts";
import { byStatus, weeklyByStatus } from "./answers";

// Laws over small worlds of every combination: the keys never step off the stops or the items,
// and no key both steps to a stop and chooses an item. And over drawn charts whose stops run
// down (a dumbbell's rows of two values, ranked bars of one) and across (lines of two series):
// every value a click can select, the keyboard can reach and select, found by trying every
// arrow key, Home and End from each place the keyboard reaches. Where the tooltip goes is
// the charts package's `tip-place.laws.test.ts`.

const range = (from: number, to: number, step: number) =>
	Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "a"];
const SNAPS = ["x", "y", "nearest"] as const;
/** No stride, rows of one, two and a week's seven, and one no whole number of stops (ignored). */
const STRIDES = [undefined, 1, 2, 7, 2.5] as const;
const STEPS = SNAPS.flatMap((snap) =>
	KEYS.flatMap((key) =>
		STRIDES.flatMap((stride) =>
			range(0, 9, 1).flatMap((count) =>
				[undefined, ...range(0, count - 1, 1)].map((index) => ({
					snap,
					key,
					count,
					index,
					stride,
				})),
			),
		),
	),
);

type Step = (typeof STEPS)[number];

/** Whether a step lands on one of `count` places, or nowhere. */
const landsIn = (next: number | undefined, count: number) =>
	next === undefined || (Number.isInteger(next) && next >= 0 && next < count);

/** The item a step chooses, from the first item when none is chosen yet. */
const itemStep = (s: Step) =>
	stepItem(s.key, s.snap, { index: s.index ?? 0, count: s.count, stride: s.stride });

/** A key's step off the stops. */
const offStops = (s: Step) => !landsIn(stepStop(s.key, s.snap, s), s.count);
/** A key's step off the stop's items. */
const offItems = (s: Step) => !landsIn(itemStep(s), s.count);
/** A key that both steps to a stop and chooses an item. */
const both = (s: Step) =>
	s.count > 0 && stepStop(s.key, s.snap, s) !== undefined && itemStep(s) !== undefined;

/** A step with no stride, or one of no whole number of stops, which no chart steps by. */
const unstrided = (s: Step) => s.stride === undefined || !Number.isInteger(s.stride);
/** A key whose step differs from the one it takes where no stride is given at all. */
const movedByStride = (s: Step) =>
	stepStop(s.key, s.snap, s) !== stepStop(s.key, s.snap, { index: s.index, count: s.count });
/** A step with no stride that moves otherwise than with none given at all. */
const movedUnstrided = (s: Step) => unstrided(s) && movedByStride(s);

describe("the keys", () => {
	it("step only onto stops", () => {
		expect(STEPS.filter((s) => offStops(s))).toEqual([]);
	});

	it("choose only among a stop's items", () => {
		expect(STEPS.filter((s) => offItems(s))).toEqual([]);
	});

	it("never both step to a stop and choose an item", () => {
		expect(STEPS.filter((s) => both(s))).toEqual([]);
	});

	it("step as they always did where a stride is none, or no whole number of stops", () => {
		expect(STEPS.filter((s) => unstrided(s)).length).toBeGreaterThan(1000);
		expect(STEPS.filter((s) => movedUnstrided(s))).toEqual([]);
	});
});

/** Where each arrow key moves from a stop, among three weeks of days in rows of seven; from none lit when left out. */
const fromDay = (index?: number) =>
	Object.fromEntries(
		["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].map((key) => [
			key,
			stepStop(key, "nearest", { index, count: 21, stride: 7 }),
		]),
	);

describe("the keys over stops in rows (a calendar's weeks)", () => {
	it("move a row's stride up and down, and one stop left and right, across a row's end too", () => {
		expect(fromDay(10)).toEqual({ ArrowLeft: 9, ArrowRight: 11, ArrowUp: 3, ArrowDown: 17 });
		expect(fromDay(6)).toEqual({ ArrowLeft: 5, ArrowRight: 7, ArrowUp: 6, ArrowDown: 13 });
		expect(fromDay(7)).toEqual({ ArrowLeft: 6, ArrowRight: 8, ArrowUp: 0, ArrowDown: 14 });
	});

	it("stay put where a move would leave the stops, and light an end with the first key", () => {
		expect(fromDay(0)).toEqual({ ArrowLeft: 0, ArrowRight: 1, ArrowUp: 0, ArrowDown: 7 });
		expect(fromDay(20)).toEqual({ ArrowLeft: 19, ArrowRight: 20, ArrowUp: 13, ArrowDown: 20 });
		expect(fromDay()).toEqual({
			ArrowLeft: 20,
			ArrowRight: 0,
			ArrowUp: 20,
			ArrowDown: 0,
		});
	});

	it("are read off the scene's hover", () => {
		const stops = Array.from({ length: 21 }, (_v, i) => ({
			key: String(i),
			title: String(i),
			x: 0,
			y: 0,
			items: [],
		}));
		expect(stepHover("ArrowDown", { snap: "nearest", stride: 7, stops }, 3)).toBe(10);
		expect(stepHover("ArrowDown", { snap: "nearest", stops }, 3)).toBeUndefined();
	});
});

const SIZE = { width: 480, height: 240 };
const ENV: Env = tileEnv(SIZE);

/** A dumbbell: two rows of two values, one of only its value now, one of only its value then. */
const dumbbell = (env: Env) =>
	dumbbellChart(
		[
			{ label: "Rose", from: 0.7, to: 0.8 },
			{ label: "Fell", from: 0.9, to: 0.6 },
			{ label: "New", from: null, to: 0.5 },
			{ label: "Gone", from: 0.4, to: null },
		],
		{ measure: measure("Retention", { percent: true }), fromLabel: "Then", toLabel: "Now" },
		env,
	);

/** A tile's chart, as the tile draws it. */
function tileDraw(of: typeof byStatus, kind: "line" | "bar") {
	const plan = planOf(tileProps(of, kind), kind);
	return plan === undefined ? () => dumbbell(ENV) : plan.draw;
}

/** Three weeks of days from a Monday, a square a day in rows of seven: up and down move a week. */
const calendar = (env: Env) =>
	calendarChart(
		{
			x: timeBuckets("2026-11-02", { grain: "day", count: 21 }),
			series: [
				{
					key: "signups",
					label: "Signups",
					values: Array.from({ length: 21 }, (_v, day) => (day * 7) % 11),
					measure: measure("Signups", { whole: true }),
				},
			],
		},
		{},
		env,
	);

const CHARTS: Readonly<Record<string, (env: Env) => Scene>> = {
	dumbbell,
	"ranked bars": tileDraw(byStatus, "bar"),
	"lines of two series": tileDraw(weeklyByStatus, "line"),
	"a calendar's days": calendar,
};

const MOVES = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

/** A chart, drawn, that records each value it selects as its stop's key and its own. */
function drawn(draw: (env: Env) => Scene) {
	const picked: string[] = [];
	render(
		<Chart
			draw={draw}
			{...SIZE}
			onSelect={(stop, item) => {
				picked.push(JSON.stringify([stop.key, item.key]));
			}}
		/>,
	);
	return { chart: screen.getByRole("group"), picked };
}

/** Where a path of keys leaves the keyboard: the value Enter then selects, else what is said there. */
function placeAfter(draw: (env: Env) => Scene, path: readonly string[]) {
	const { chart, picked } = drawn(draw);
	for (const key of path) fireEvent.keyDown(chart, { key });
	fireEvent.keyDown(chart, { key: "Enter" });
	const said = chart.querySelector("[aria-live]")?.textContent ?? "";
	cleanup();
	return picked.at(0) ?? `nothing selected: ${said}`;
}

/** Every value the keyboard can select: each place it reaches, tried with every move from there. */
function keyboardPicks(draw: (env: Env) => Scene) {
	const seen = new Set<string>();
	let paths: string[][] = [[]];
	while (paths.length > 0) {
		paths = paths.flatMap((path) =>
			MOVES.flatMap((key) => {
				const place = placeAfter(draw, [...path, key]);
				if (seen.has(place)) return [];
				seen.add(place);
				return [[...path, key]];
			}),
		);
	}
	return [...seen].filter((place) => !place.startsWith("nothing"));
}

/** Every value a click on a value's own dot selects. */
function clickPicks(draw: (env: Env) => Scene) {
	const { chart, picked } = drawn(draw);
	for (const stop of draw(ENV).hover?.stops ?? [])
		for (const item of stop.items) fireEvent.click(chart, { clientX: item.x, clientY: item.y });
	cleanup();
	return [...new Set(picked)];
}

const REACH = Object.entries(CHARTS).map(([name, draw]) => {
	const scene = draw(ENV);
	const keyboard = new Set(keyboardPicks(draw));
	const clicked = clickPicks(draw);
	return {
		name,
		snap: scene.hover?.snap,
		most: Math.max(0, ...(scene.hover?.stops ?? []).map((stop) => stop.items.length)),
		clicked,
		unreached: clicked.filter((pick) => !keyboard.has(pick)),
	};
});

describe("the keyboard", () => {
	it("reaches and selects every value a click can, where stops run down and across", () => {
		const shapes = REACH.map(({ name, snap, most }) => ({ name, snap, most }));
		expect(shapes).toEqual([
			{ name: "dumbbell", snap: "y", most: 2 },
			{ name: "ranked bars", snap: "y", most: 1 },
			{ name: "lines of two series", snap: "x", most: 2 },
			{ name: "a calendar's days", snap: "nearest", most: 1 },
		]);
		expect(REACH.map((at) => at.clicked.length)).toEqual([6, 3, 4, 21]);
		expect(REACH.filter((at) => at.unreached.length > 0)).toEqual([]);
	});
});
