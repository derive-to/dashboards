import {
	type Box,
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
/** Left and right by none given, one, a week's seven, and no whole number of stops (ignored). */
const SIDEWAYS = [undefined, 1, 7, 2.5] as const;
const STEPS = SNAPS.flatMap((snap) =>
	KEYS.flatMap((key) =>
		STRIDES.flatMap((stride) =>
			SIDEWAYS.flatMap((sideways) =>
				range(0, 9, 1).flatMap((count) =>
					[undefined, ...range(0, count - 1, 1)].map((index) => ({
						snap,
						key,
						count,
						index,
						stride,
						sideways,
					})),
				),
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
	stepItem(s.key, s.snap, {
		index: s.index ?? 0,
		count: s.count,
		stride: s.stride,
		sideways: s.sideways,
	});

/** A key's step off the stops. */
const offStops = (s: Step) => !landsIn(stepStop(s.key, s.snap, s), s.count);
/** A key's step off the stop's items. */
const offItems = (s: Step) => !landsIn(itemStep(s), s.count);
/** A key that both steps to a stop and chooses an item. */
const both = (s: Step) =>
	s.count > 0 && stepStop(s.key, s.snap, s) !== undefined && itemStep(s) !== undefined;

/** A count of stops no chart steps by: none, or no whole number. */
const noStride = (n: number | undefined) => n === undefined || !Number.isInteger(n);
/** A step with no stride and no sideways step, or only ones of no whole number of stops. */
const unstrided = (s: Step) => noStride(s.stride) && noStride(s.sideways);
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

	it("step as they always did where a stride and a sideways step are none, or no whole number of stops", () => {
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

	it("move left and right by a sideways step where one is given, up and down by the stride", () => {
		const weeks = (index: number) =>
			Object.fromEntries(
				["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].map((key) => [
					key,
					stepStop(key, "nearest", { index, count: 21, stride: 1, sideways: 7 }),
				]),
			);
		expect(weeks(10)).toEqual({ ArrowLeft: 3, ArrowRight: 17, ArrowUp: 9, ArrowDown: 11 });
		expect(weeks(3)).toEqual({ ArrowLeft: 3, ArrowRight: 10, ArrowUp: 2, ArrowDown: 4 });
		expect(weeks(16)).toEqual({ ArrowLeft: 9, ArrowRight: 16, ArrowUp: 15, ArrowDown: 17 });
		expect(weeks(0)).toEqual({ ArrowLeft: 0, ArrowRight: 7, ArrowUp: 0, ArrowDown: 1 });
		expect(weeks(20)).toEqual({ ArrowLeft: 13, ArrowRight: 20, ArrowUp: 19, ArrowDown: 20 });
	});

	it("holds at a calendar row edge instead of moving against the arrow", () => {
		const stops = Array.from({ length: 14 }, (_, i) => ({
			key: String(i),
			title: String(i),
			x: i % 7,
			y: Math.floor(i / 7),
			items: [],
			band: { x: i % 7, y: Math.floor(i / 7), width: 1, height: 1 },
		}));
		const hover = { snap: "nearest", stride: 7, stops } as const;
		expect(stepHover("ArrowRight", hover, 6)).toBe(6);
		expect(stepHover("ArrowLeft", hover, 7)).toBe(7);
		expect(stepHover("ArrowDown", hover, 6)).toBe(13);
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
		const weeks = { snap: "nearest", stride: 1, across: 7, stops } as const;
		expect(stepHover("ArrowRight", weeks, 3)).toBe(10);
		expect(stepHover("ArrowDown", weeks, 3)).toBe(4);
	});
});

/** A calendar of signups over `count` days from a Monday, drawn at `env`. */
const calendarOf = (count: number, env: Env) =>
	calendarChart(
		{
			x: timeBuckets("2026-01-05", { grain: "day", count }),
			series: [
				{
					key: "signups",
					label: "Signups",
					values: Array.from({ length: count }, (_v, day) => (day * 7) % 11),
					measure: measure("Signups", { whole: true }),
				},
			],
		},
		{},
		env,
	);

/** Which way each arrow key points, as a step of a square's left and top in pitches. */
const POINTS = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
} as const;

/** Whether `b` is the next square from `a` the way `by` points: the next pitch along, on the same line. */
function pointsTo(a: Box, b: Box, by: readonly [number, number]): boolean {
	const along = (from: number, to: number, side: number, way: number) =>
		way === 0
			? Math.abs(to - from) < 0.5
			: (to - from) * way > 0 && (to - from) * way <= side * 1.5;
	return along(a.x, b.x, a.width, by[0]) && along(a.y, b.y, a.height, by[1]);
}

/**
 * Each day of a drawn calendar whose arrow key, pressed where a square is drawn right beside,
 * over or under it that way, lands anywhere but that square's day; and how many such presses.
 */
function pressesOff(scene: Scene): { off: string[]; pressed: number } {
	const hover = scene.hover;
	const stops = hover?.stops ?? [];
	const off: string[] = [];
	let pressed = 0;
	stops.forEach((stop, i) => {
		for (const [key, by] of Object.entries(POINTS)) {
			const there = stops.findIndex(
				(other) =>
					stop.band !== undefined &&
					other.band !== undefined &&
					pointsTo(stop.band, other.band, by),
			);
			if (there < 0 || hover === undefined) continue;
			pressed += 1;
			const landed = stepHover(key, hover, i);
			if (landed !== there)
				off.push(`${key} from ${stop.key}: ${String(landed)}, not ${String(there)}`);
		}
	});
	return { off, pressed };
}

describe("the arrow keys on a calendar", () => {
	it.each([
		["blocks of seven days across", 60],
		["columns of a week", 200],
	])("land on the day drawn the way they point, in %s", (_arrangement, count) => {
		const { off, pressed } = pressesOff(calendarOf(count, tileEnv({ width: 900, height: 400 })));
		expect(pressed).toBeGreaterThan(count);
		expect(off).toEqual([]);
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
