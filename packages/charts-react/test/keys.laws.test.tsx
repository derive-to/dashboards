import { dumbbellChart, type Env, measure, type Scene } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Chart } from "../src/Chart";
import { stepItem, stepStop } from "../src/keys";
import { planOf } from "../src/plan";
import { tileEnv, tileProps } from "./answer-parts";
import { byStatus, weeklyByStatus } from "./answers";

// Laws over small worlds of every combination: the keys never step off the stops or the items,
// and no key both steps to a stop and chooses an item. And over drawn charts whose stops run
// down (a dumbbell's rows of two values, ranked bars of one) and across (lines of two series):
// every value a click can select, the keyboard can reach and select, found by trying every
// arrow key, Home and End from each place the keyboard reaches. Where the tooltip goes is
// `tip-place.laws.test.tsx`.

const range = (from: number, to: number, step: number) =>
	Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "a"];
const SNAPS = ["x", "y", "nearest"] as const;
const STEPS = SNAPS.flatMap((snap) =>
	KEYS.flatMap((key) =>
		range(0, 4, 1).flatMap((count) =>
			[undefined, ...range(0, count - 1, 1)].map((index) => ({ snap, key, count, index })),
		),
	),
);

type Step = (typeof STEPS)[number];

/** Whether a step lands on one of `count` places, or nowhere. */
const landsIn = (next: number | undefined, count: number) =>
	next === undefined || (Number.isInteger(next) && next >= 0 && next < count);

/** The item a step chooses, from the first item when none is chosen yet. */
const itemStep = (s: Step) => stepItem(s.key, s.snap, { index: s.index ?? 0, count: s.count });

/** A key's step off the stops. */
const offStops = (s: Step) => !landsIn(stepStop(s.key, s.snap, s), s.count);
/** A key's step off the stop's items. */
const offItems = (s: Step) => !landsIn(itemStep(s), s.count);
/** A key that both steps to a stop and chooses an item. */
const both = (s: Step) =>
	s.count > 0 && stepStop(s.key, s.snap, s) !== undefined && itemStep(s) !== undefined;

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

const CHARTS: Readonly<Record<string, (env: Env) => Scene>> = {
	dumbbell,
	"ranked bars": tileDraw(byStatus, "bar"),
	"lines of two series": tileDraw(weeklyByStatus, "line"),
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
		]);
		expect(REACH.map((at) => at.clicked.length)).toEqual([6, 3, 4]);
		expect(REACH.filter((at) => at.unreached.length > 0)).toEqual([]);
	});
});
