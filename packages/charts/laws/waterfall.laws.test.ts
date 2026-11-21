import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { keyOf, type Measure, type Value, type WaterfallStep, waterfallChart } from "../src/index";
import {
	anySlots,
	envs,
	headers,
	keyed,
	measures,
	names,
	numbers,
	pointsWriters,
	roomyEnvs,
	rowsOf,
	settled,
	values,
} from "./arbitraries";
import { countsTheRest, numbersUneven } from "./row-bars";
import { noValueSaid, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { acrossZero, palette } from "./scene-reads";
import {
	astray,
	emptyBars,
	joinsAcrossGap,
	joinsPastNoValue,
	lengthsOffData,
	miscoloured,
	offZero,
	type Read,
	seams,
	sharesMiswritten,
	signsOffData,
	valuesOnBars,
} from "./waterfall-rows";

/**
 * A waterfall keeps every law of a chart, for any steps: totals and changes, values missing,
 * not finite, tiny or below zero, two with one label, more rows than fit. Its own laws: each
 * bar is on its step's row under its step's key, each change starts where the bar before it
 * ended, a total stands on zero, every bar's length is in proportion to its step; a change is
 * written with the sign of the way it went (a share's in the host's points, or as its two
 * values), and is green or red only by the measure's `better`, the way it went and only when
 * its number is written, grey when it reads as none, and a total is quiet; no number is written
 * over a bar or across the zero line, and one is written beside every bar or beside none; a
 * step with no value has no bar and no hairline into it or out of it, and the summary counts
 * it; and the rows drawn are the first that fit and a closing total, the rest counted in a line.
 */
const step: fc.Arbitrary<WaterfallStep<Value>> = fc
	.record({
		label: names,
		value: values,
		kind: fc.constantFrom("total" as const, "change" as const, "none" as const),
	})
	.map(({ kind, ...given }) => (kind === "none" ? given : { ...given, kind }));

/** A share's measure, with or without a better way. */
const shares: fc.Arbitrary<Measure> = measures.filter((m) => m.share === true);

/**
 * A share walked from just inside a tenth of a percent by changes of a tenth of a point or
 * less: changes whose two running totals read alike while their points read as some, or as
 * none, are tried often.
 */
const shareSteps: fc.Arbitrary<WaterfallStep<Value>[]> = fc
	.tuple(
		fc.record({
			label: names,
			value: fc.integer({ min: 0, max: 1000 }).map((k) => k / 1000 - 4.9e-4),
		}),
		fc.array(
			fc.record({
				label: names,
				value: fc.oneof(
					fc.double({ min: -1e-3, max: 1e-3, noNaN: true }),
					fc.constantFrom(8.8e-4, -8.8e-4),
				),
			}),
			{ minLength: 1, maxLength: 8 },
		),
	)
	.map(([start, changes]) => [{ ...start, kind: "total" as const }, ...changes]);

/** Waterfalls of some steps read by some measures, in some sizes, written in points or not. */
const waterfallsOf = (
	steps: fc.Arbitrary<WaterfallStep<Value>[]>,
	read: fc.Arbitrary<Measure>,
	env = envs,
) =>
	fc.record({
		steps: keyed(steps),
		env,
		header: headers,
		measure: read,
		slot: anySlots,
		points: fc.option(pointsWriters, { nil: undefined }),
	});

/** Any steps by any measure, and now and then a share walked by changes too small to read. */
const waterfalls = fc.oneof(
	{ weight: 3, arbitrary: waterfallsOf(rowsOf(step), measures) },
	{ weight: 1, arbitrary: waterfallsOf(shareSteps, shares) },
);

/** A few steps, each with a value, in a chart with room for them all. */
const roomy = waterfallsOf(
	fc.array(
		fc.record({
			label: names,
			value: numbers,
			kind: fc.constantFrom("total" as const, "change" as const),
		}),
		{ minLength: 1, maxLength: 5 },
	),
	measures,
	roomyEnvs,
);

type Given = typeof waterfalls extends fc.Arbitrary<infer T> ? T : never;

const chart = ({ steps, env, header, measure, slot, points }: Given) =>
	waterfallChart(
		steps,
		{ ...header, measure, slot, ...(points === undefined ? {} : { points }) },
		env,
	);

/** What the laws read a change by: the measure, the host's points writer, the chart's colour. */
const changeRead = ({ measure, points, slot }: Given): Read => ({
	measure,
	points,
	own: palette(slot),
});

/** Whether any step has a value to draw. */
const someValued = (steps: readonly WaterfallStep<Value>[]) =>
	steps.some((s) => settled(s.value) !== null);

describe("a waterfall", () => {
	sceneLaws(
		waterfalls.map(
			(given): Drawn => ({
				env: given.env,
				some: someValued(given.steps),
				draw: () => chart(given),
				settled: () =>
					chart({ ...given, steps: given.steps.map((s) => ({ ...s, value: settled(s.value) })) }),
			}),
		),
	);

	it("draws each bar on its step's row, under its step's key", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				expect(astray(chart(given), given.steps)).toEqual([]);
			}),
		);
	});

	it("starts each change where the bar before it ends, its length the change on one scale", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				const scene = chart(given);
				expect(seams(scene, given.steps)).toEqual([]);
				expect(lengthsOffData(scene, given.steps, given.measure)).toEqual([]);
			}),
		);
	});

	it("stands every total on the zero line", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				expect(offZero(chart(given), given.steps)).toEqual([]);
			}),
		);
	});

	it("colours a change by the measure's better and the way the change given went, only when its number is written, grey when it reads as none, and a total quietly", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				expect(miscoloured(chart(given), given.steps, changeRead(given))).toEqual([]);
			}),
		);
	});

	it("writes each change with the sign of the way the change given went, and none when it reads as none", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				expect(signsOffData(chart(given), given.steps, changeRead(given))).toEqual([]);
			}),
		);
	});

	it("writes a change in a share as the host's points of its size with one sign, never a percent, and as its two values with no points writer", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				expect(sharesMiswritten(chart(given), given.steps, changeRead(given))).toEqual([]);
			}),
		);
	});

	it("draws no bar and no hairline for a step with no value, writes no number over a bar, and a number beside every bar or beside none", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				const scene = chart(given);
				expect(emptyBars(scene, given.steps)).toEqual([]);
				expect(joinsPastNoValue(scene, given.steps)).toEqual([]);
				expect(valuesOnBars(scene, given.env)).toEqual([]);
				expect(numbersUneven(scene)).toBe(false);
			}),
		);
	});

	it("writes no number across the zero line", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				expect(acrossZero(chart(given), given.env)).toEqual([]);
			}),
		);
	});

	it("counts in its summary every step given that has no value", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				const none = given.steps.filter((s) => settled(s.value) === null).length;
				expect(noValueSaid(chart(given).summary, "step")).toBe(none);
			}),
		);
	});

	it("draws the first rows that fit and a closing total, and counts the rest", () => {
		fc.assert(
			fc.property(waterfalls, (given) => {
				const scene = chart(given);
				const keys = given.steps.map((s) => keyOf(s));
				expect(countsTheRest(scene, keys)).toBe(true);
				expect(astray(scene, given.steps)).toEqual([]);
				expect(joinsAcrossGap(scene)).toBe(false);
			}),
		);
	});

	it("draws every step when a few, each with a value, have the room", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				expect(stopsOf(chart(given)).map((s) => s.key)).toEqual(given.steps.map((s) => keyOf(s)));
			}),
		);
	});
});
