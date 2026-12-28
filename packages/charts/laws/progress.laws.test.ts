import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	BAD,
	type Env,
	type Measure,
	OTHER,
	type Progress,
	progressChart,
	seriesPaint,
	type ValueIn,
} from "../src/index";
import { driverValues, envsWithin, measures, placeSlots, settled, values } from "./arbitraries";
import { angleOf, pieceEdges } from "./ring-reads";
import { flat, of, stopsOf } from "./scene";
import { sceneLaws } from "./scene-laws";

/**
 * A progress ring is drawn beside a headline number: one value and its goal, alone in whatever
 * box it is given, with no header, no axis and no words. It keeps every law of a chart, and these
 * of its own, for any value and goal (missing, not finite, below zero, zero, huge, tiny, decimal
 * text) in any measure at any size: its arc turns from twelve o'clock clockwise by the value's
 * share of the goal, held to a whole turn, give or take the least a mark is drawn at and the gap
 * that keeps a ring short of its goal open; it is whole only at or past the goal; it is a grey
 * track and an arc in the chart's colour, the bad colour only past a goal the measure says is a
 * limit; it draws a ring only for a value of none or more against a goal above zero in a measure
 * that adds up, and with none it draws nothing; and it writes no word in the picture.
 */
type Given = { progress: Progress; measure: Measure; slot: number; env: Env };

/** The house's numbers a ring is drawn with, stated here: the least a mark is drawn at, and the gap that parts two fills. */
const LEAST = 0.5;
const PARTING = 2;
/** Whether a value's share is none, or enough for a number to hold in full: between the two, the last rounding says which. */
const held = (value: number, share = 0) => value === 0 || share >= 2 ** -1022;

const chart = ({ progress, measure, slot, env }: Given) =>
	progressChart(progress, { measure, slot }, env);

/** A value as a host sends it: a number, nothing, not a number, or decimal text. */
const given = fc.oneof({ weight: 4, arbitrary: values }, { weight: 1, arbitrary: driverValues });

const charts = fc.record({
	progress: fc.record({ value: given, goal: given }),
	measure: fc.oneof(
		{ weight: 6, arbitrary: measures },
		{ weight: 1, arbitrary: measures.map((m) => ({ ...m, additive: false as const })) },
	),
	slot: placeSlots,
	env: envsWithin([10, 320], [10, 320]),
});

/** A value as read: a number, a number given as text, or none. */
const readOf = (value: ValueIn): number | null => {
	if (typeof value === "string") return Number(value);
	return settled(value ?? null);
};

/**
 * The share of the goal a ring owes, or none where it owes no ring: no value or goal, a goal of
 * none or less, a value below none, a measure that does not add up, or a share past what a
 * number holds (a goal so near none that dividing by it runs off).
 */
function owedShare({ progress, measure }: Given): number | undefined {
	const value = readOf(progress.value);
	const goal = readOf(progress.goal);
	if (value === null || goal === null || measure.additive === false) return undefined;
	const share = value / goal;
	return goal > 0 && value >= 0 && Number.isFinite(share) ? share : undefined;
}

/** How far the arc turns, read off its outer edge as the sum of its steps: a whole turn reads whole. */
function turnOf(scene: Scene, env: Env): number | undefined {
	const [arc] = of(scene, "bar", "path");
	if (arc === undefined) return undefined;
	const centre = { cx: env.width / 2, cy: env.height / 2 };
	const angles = pieceEdges(arc.d).outer.map((p) => angleOf(p, centre));
	return angles.slice(1).reduce((sum, angle, i) => {
		const step = angle - (angles[i] ?? 0);
		return sum + (step < -Math.PI ? step + 2 * Math.PI : step);
	}, 0);
}

type Scene = ReturnType<typeof progressChart>;

/** Whether a box has room for a ring: the least a plot may be, the house's number stated here. */
const roomy = (env: Env) => env.width >= 24 && env.height >= 24;

describe("law: a progress ring", () => {
	sceneLaws(
		charts.map((one) => ({
			env: one.env,
			draw: () => chart(one),
			settled: () =>
				chart({
					...one,
					progress: {
						value:
							typeof one.progress.value === "number"
								? settled(one.progress.value)
								: one.progress.value,
						goal:
							typeof one.progress.goal === "number"
								? settled(one.progress.goal)
								: one.progress.goal,
					},
				}),
			some: owedShare(one) !== undefined,
		})),
	);

	it("turns its arc by the value's share of the goal, held to a whole turn", () => {
		fc.assert(
			fc.property(charts, (one) => {
				const share = owedShare(one);
				fc.pre(share !== undefined && share > 0 && roomy(one.env));
				const outer = Math.min(one.env.width, one.env.height) / 2;
				const owed = Math.min(1, share ?? 0) * 2 * Math.PI;
				const give = Math.max(LEAST, PARTING) / outer + 0.3 / outer;
				expect(Math.abs((turnOf(chart(one), one.env) ?? 0) - owed)).toBeLessThanOrEqual(give);
			}),
		);
	});

	it("is whole only at or past the goal", () => {
		fc.assert(
			fc.property(charts, (one) => {
				const share = owedShare(one);
				fc.pre(share !== undefined && roomy(one.env));
				const turn = turnOf(chart(one), one.env);
				const whole = turn !== undefined && turn > 2 * Math.PI - 1e-6;
				expect(whole).toBe((share ?? 0) >= 1);
			}),
		);
	});

	it("is a grey track and an arc in the chart's colour, the bad colour only past a limit", () => {
		fc.assert(
			fc.property(charts, (one) => {
				const scene = chart(one);
				const share = owedShare(one);
				fc.pre(share !== undefined && roomy(one.env));
				expect(of(scene, "band", "path").map((path) => path.fill)).toEqual([OTHER]);
				const value = readOf(one.progress.value) ?? 0;
				const goal = readOf(one.progress.goal) ?? 0;
				fc.pre(held(value, share));
				const over =
					one.measure.better === "down" &&
					one.measure.text(value) !== one.measure.text(goal) &&
					value > goal;
				const arcs = of(scene, "bar", "path").map((path) => path.fill);
				expect(arcs).toEqual(value > 0 ? [over ? BAD : seriesPaint(one.slot)] : []);
			}),
		);
	});

	it("draws no ring where there is nothing to fill, and no word ever", () => {
		fc.assert(
			fc.property(charts, (one) => {
				const scene = chart(one);
				expect(flat(scene.nodes).filter((node) => node.kind === "text")).toEqual([]);
				if (owedShare(one) !== undefined && roomy(one.env)) return;
				expect(scene.nodes).toEqual([]);
				expect(stopsOf(scene)).toEqual([]);
			}),
		);
	});
});
