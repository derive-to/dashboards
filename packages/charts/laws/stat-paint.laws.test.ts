import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { statChart } from "../src/index";
import { anySlots, measures, numbers, pointsWriters, roomyEnvs, tables } from "./arbitraries";
import { wayIn, worthFor, worthsIn } from "./scene-reads";
import { changeHeads, courseOff, headOwed, miscoloured } from "./stat-reads";

/**
 * A stat's colours go by its data: its change's head is the one its two numbers owe (its arrow
 * for the way they read as having gone, then how far, worked out here apart from the chart; the
 * arrow alone for no change), and it is coloured by the way that arrow says it went (good or bad
 * by the measure, grey for none, ink where neither way is better), so no arrow is grey and no
 * level arrow is green; and its summary says the change was better or worse exactly where that
 * colour does. Its course wears the stat's own colour (its `slot`), or the colour its series
 * brings.
 */

/**
 * A number and what it is read against: any two, two shares too close to write apart ("40%"
 * both), or two small numbers that differ and read alike ("$0" both, one twice the other).
 */
const twos = fc.oneof(
	fc.record({ value: numbers, against: numbers }),
	fc
		.tuple(fc.integer({ min: -3, max: 3 }), fc.integer({ min: -3, max: 3 }))
		.map(([a, b]) => ({ value: 0.4 + a * 0.0001, against: 0.4 + b * 0.0001 })),
	fc
		.tuple(fc.integer({ min: 1, max: 4 }), fc.integer({ min: 1, max: 4 }))
		.map(([a, b]) => ({ value: a * 0.001, against: b * 0.001 })),
);

/** A stat with a change to draw, in the room for it: a share's in points or not. */
const changes = fc
	.record({
		two: twos,
		measure: measures,
		points: fc.option(pointsWriters, { nil: undefined }),
		env: roomyEnvs,
	})
	.map(({ two, measure, points, env }) => ({
		env,
		change: { ...two, measure, points },
		options: {
			title: "T",
			measure,
			...two,
			againstLabel: "last month",
			...(points === undefined ? {} : { points }),
		},
	}));

/** A stat with a course, its own slot given or not. */
const courses = fc
	.record({
		table: tables,
		env: roomyEnvs,
		slot: fc.option(anySlots, { nil: undefined }),
		measure: measures,
	})
	.map(({ table, env, slot, measure }) => ({
		table,
		env,
		slot,
		options: { title: "T", measure, value: 1, ...(slot === undefined ? {} : { slot }) },
	}));

describe("a stat's colours", () => {
	it("write the change its two numbers owe, the arrow alone for no change, and colour it by the way it went", () => {
		fc.assert(
			fc.property(changes, ({ env, change, options }) => {
				const heads = changeHeads(statChart(undefined, options, env));
				expect(heads.map((head) => head.text)).toEqual(heads.map(() => headOwed(change)));
				expect(miscoloured(heads, options.measure.better)).toEqual([]);
			}),
		);
	});

	it("say its change went the better way or the worse exactly as the way it went and the measure owe", () => {
		fc.assert(
			fc.property(changes, ({ env, change, options }) => {
				const { summary } = statChart(undefined, options, env);
				const worth = worthFor(wayIn(headOwed(change)), options.measure.better);
				expect(worthsIn(summary)).toEqual([worth].filter((said) => said !== ""));
			}),
		);
	});

	it("draw its change line wherever its two numbers are a few digits long", () => {
		fc.assert(
			fc.property(changes, fc.integer({ min: 1, max: 999 }), ({ env, options }, against) => {
				const short = { ...options, against, value: against + 1 };
				expect(changeHeads(statChart(undefined, short, env))).toHaveLength(1);
			}),
		);
	});

	it("dress its course in its own slot's colour, or the colour its series brings; never its series' own slot", () => {
		fc.assert(
			fc.property(courses, ({ table, env, slot, options }) => {
				expect(courseOff(statChart(table, options, env), table, slot)).toEqual([]);
			}),
		);
	});
});
