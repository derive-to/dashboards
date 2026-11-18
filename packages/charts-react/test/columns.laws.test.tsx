import type { Scene } from "@derive-to/dashboards-charts";
import type { TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { planOf } from "../src/plan";
import { tileEnv, tileProps } from "./answer-parts";
import * as answers from "./answers";
import { offValue, valueTicks } from "./column-ends";

// Law: over time, a bar tile's column reaches its own value unless its series are the parts of
// one split, which stack into the whole they make. Separate measures (Tasks and Hours) stand side
// by side: stacked, a column would reach their total, which means nothing. A column's end is read
// against the axis's own numbers: the scale the written ticks fit, never the chart's.

const SIZES = [
	{ width: 480, height: 240 },
	{ width: 320, height: 90 },
];

type Columns = { answer: TileAnswer; split: boolean; scene: Scene };

/** Every bar tile over time of the hand-written answers, at each size. */
const WORLD: readonly Columns[] = Object.values(answers).flatMap((answer) => {
	const plan = answer.time === undefined ? undefined : planOf(tileProps(answer, "bar"), "bar");
	return plan === undefined || plan.drew !== "bar"
		? []
		: SIZES.map((size) => ({
				answer,
				split: plan.drawn.split,
				scene: plan.draw(tileEnv(size)),
			}));
});

const columns = (of: Columns) => of.scene.nodes.filter((node) => node.kind === "rect").length;

/** Whether a scene is a split's parts with more than one column to a stop, which stack. */
const stacked = (of: Columns) => of.split && columns(of) > 2;

/** Whether a scene's first stop holds more than one series. */
const several = (of: Columns) => (of.scene.hover?.stops[0]?.items.length ?? 0) > 1;

/** Each column whose end is off its own value, with the chart it is in. */
const offOf = (of: Columns) => offValue(of.scene).map((off) => ({ ...off, of: of.scene.summary }));

/** Where each column of a scene starts across. */
const lefts = (scene: Scene | undefined) =>
	scene?.nodes.flatMap((node) => (node.kind === "rect" && node.part === "bar" ? [node.x] : []));

describe("a bar tile over time", () => {
	it("draws each column to its own value unless its series are the parts of a split", () => {
		const whole = WORLD.filter((of) => !of.split);
		expect(whole.filter((of) => several(of)).length).toBe(SIZES.length);
		expect(whole.flatMap((of) => offOf(of))).toEqual([]);
	});

	it("stacks a split's parts into the whole they make", () => {
		const parts = WORLD.filter((of) => stacked(of));
		expect(parts.length).toBeGreaterThan(0);
		expect(parts.filter((of) => offValue(of.scene).length === 0)).toEqual([]);
	});

	it("stands Tasks and Hours side by side, each under an axis to its own top", () => {
		const scene = WORLD.find((of) => of.answer === answers.weeklyTasksAndHours)?.scene;
		expect(valueTicks(scene).at(-1)?.text).toBe("15");
		expect(new Set(lefts(scene)).size).toBe(4);
	});
});
