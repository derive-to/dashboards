import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { textBounds } from "../laws/scene";
import { measure, type PartRow, partsChart, type Scene } from "../src/index";
import { of, sized } from "./helpers";

// Laws of the leaders beside a parts bar: a leader from the line past the bar that turns across
// never runs over a name on the line next to the bar, where it would pass a few pixels from it and read as part of it
// ("Open" turning into "Closed").

const cases = measure("Cases", { whole: true });
const NAMES = [
	"Closed",
	"Open",
	"Dismissed",
	"Read-only",
	"Waiting for user",
	"Snoozed",
	"Escalated",
	"Spam",
	"Merged",
	"Pending",
];

const chartArb = fc.record({
	values: fc.array(fc.integer({ min: 1, max: 20_000 }), { minLength: 2, maxLength: NAMES.length }),
	width: fc.integer({ min: 240, max: 960 }),
	height: fc.integer({ min: 120, max: 420 }),
	names: fc.constantFrom("over" as const, "under" as const),
});

/** How near a run across may pass a name's text and still read apart from it. */
const LANE = 12;

/** The pieces across of every leader that turns: its height and its span. */
function runsAcross(scene: Scene) {
	return of(scene, "leader", "path").flatMap((path) => {
		const points = [...path.d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/gu)].map(
			(m) => [Number(m[1]), Number(m[2])] as const,
		);
		const [, turn, across] = points;
		if (points.length < 4 || turn === undefined || across === undefined) return [];
		return [
			{
				key: path.key,
				y: turn[1],
				left: Math.min(turn[0], across[0]),
				right: Math.max(turn[0], across[0]),
			},
		];
	});
}

/** The names on the line next to the bar, each with its box, and the keys of those past it. */
function namesByLine(scene: Scene, at: ReturnType<typeof sized>) {
	const bar = of(scene, "bar", "rect")[0];
	if (bar === undefined) return { near: [], past: new Set<string | undefined>() };
	const names = of(scene, "name", "text").filter((t) => t.anchor === "middle");
	const gap = (y: number) => Math.min(Math.abs(y - bar.y), Math.abs(y - bar.y - bar.height));
	const nearest = Math.min(...names.map((t) => gap(t.y)));
	const near = names.filter((t) => gap(t.y) < nearest + 1);
	return {
		near: near.map((t) => ({ key: t.key, box: textBounds(t, at.measure) })),
		past: new Set(names.filter((t) => !near.includes(t)).map((t) => t.key)),
	};
}

/** The parts, named by status in order. */
const rowsOf = (values: readonly number[]): PartRow[] =>
	values.map((value, i) => ({ label: NAMES[i] ?? `Part ${i}`, value }));

type Run = ReturnType<typeof runsAcross>[number];
type Name = ReturnType<typeof namesByLine>["near"][number];

/** Whether a run across passes over another label's name, nearer than a lane. */
const runsOver = (run: Run, { key, box }: Name) =>
	key !== run.key &&
	run.left < box.right &&
	box.left < run.right &&
	run.y > box.top - LANE &&
	run.y < box.bottom + LANE;

describe("the leaders beside a parts bar", () => {
	it("from the line past the bar never turn across over a name on the line next to it", () => {
		fc.assert(
			fc.property(chartArb, ({ values, width, height, names }) => {
				const rows = rowsOf(values);
				const at = sized(width, height);
				const scene = partsChart(rows, { measure: cases, names }, at);
				const { near, past } = namesByLine(scene, at);
				const over = runsAcross(scene)
					.filter((run) => past.has(run.key))
					.flatMap((run) =>
						near
							.filter((name) => runsOver(run, name))
							.map(({ key }) => `${String(run.key)} runs over ${String(key)}`),
					);
				expect(over).toEqual([]);
			}),
			{
				numRuns: 300,
				examples: [
					[
						{
							values: [11_847, 482, 404, 339, 103, 60, 41],
							width: 680,
							height: 260,
							names: "over",
						},
					],
					// A run across that ended where a name started, drawn a tenth of a pixel over it.
					[
						{
							values: [10_640, 7971, 13_414, 10_319, 1232, 13_275],
							width: 325,
							height: 120,
							names: "over",
						},
					],
				],
			},
		);
	});
});
