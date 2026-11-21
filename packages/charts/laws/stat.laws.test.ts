import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { measure, type StatOptions, statChart, type TimeTable, type Value } from "../src/index";
import {
	anySlots,
	envs,
	measures,
	names,
	numbers,
	pointsWriters,
	ROOMY,
	roomyEnvs,
	settled,
	settledTable,
	tables,
	values,
} from "./arbitraries";
import { courseOffData } from "./drawn-course";
import { noValueSaid, stopsOf, texts } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { arrowFor, wayAsWritten } from "./scene-reads";
import { changeHeads, headOwed } from "./stat-reads";
import { emptyTitles } from "./time-reads";

/**
 * A stat keeps every law of a chart, for any number read against any other or none, with a
 * course under it or not, a share's change in points or not; it writes its number as the
 * number's own text; it draws its course, when it has the room, on one scale (it writes no
 * numbers up the side of its course, so there is no axis to hold it to); it draws no number it
 * does not have, and says so; it takes an empty title of its course as no title; with both its
 * numbers and the room it draws one change line, a host's points written as a size, its own
 * arrow saying which way; and it writes no percent of a number that is not above zero. What it
 * says of its change and its course is in `stat-words.laws.test.ts`; its colours are in
 * `stat-paint.laws.test.ts`.
 */

const stats = fc.record({
	table: fc.option(tables, { nil: undefined }),
	env: envs,
	options: fc.record(
		{
			title: names,
			measure: measures,
			value: values,
			text: names,
			against: values,
			againstLabel: names,
			points: pointsWriters,
			slot: anySlots,
		},
		{ requiredKeys: ["title", "measure", "value"] },
	),
});

/** Whether some whole period of a course has a value: one the data covers all of, still running or not. */
const whole = (table: TimeTable | undefined) =>
	(table?.series[0]?.values ?? []).some(
		(v, i) => settled(v) !== null && table?.x.buckets[i]?.partial === undefined,
	);

/** Stats with a course to draw and the room the base laws give a chart: `ROOMY` by `ROOMY` or more. */
const roomy = stats.filter(
	({ table, env }) => whole(table) && env.width >= ROOMY && env.height >= ROOMY,
);

/** A stat's options as these laws give them: numbers, never decimal text. */
type NumberStat = StatOptions & { value: Value; against?: Value };

/** The stat's options with every number that is not finite taken as missing. */
const settledStat = ({ against, ...options }: NumberStat): NumberStat => ({
	...options,
	value: settled(options.value),
	...(against === undefined ? {} : { against: settled(against) }),
});

/** The ways a number may be written: the host's own text when it says something, else the measure's, whole or short. */
function writings(options: NumberStat): string[] {
	const value = settled(options.value);
	if (value === null) return [];
	const own = options.text === undefined || options.text === "" ? [] : [options.text];
	return own.length > 0 ? own : [options.measure.text(value), options.measure.tick(value)];
}

describe("a stat", () => {
	sceneLaws(
		stats.map(
			({ table, env, options }): Drawn => ({
				env,
				draw: () => statChart(table, options, env),
				settled: () =>
					statChart(
						table === undefined ? undefined : settledTable(table),
						settledStat(options),
						env,
					),
				some: settled(options.value) !== null || whole(table),
			}),
		),
	);

	it("writes its number as the number's own text, or not at all", () => {
		fc.assert(
			fc.property(stats, ({ table, env, options }) => {
				const written = texts(statChart(table, options, env), "value");
				expect(written.filter((text) => !writings(options).includes(text))).toEqual([]);
			}),
		);
	});

	it("draws its course's values at their heights on one scale, on its line", () => {
		fc.assert(
			fc.property(stats, ({ table, env, options }) => {
				expect(courseOffData(statChart(table, options, env), table)).toEqual([]);
			}),
		);
	});

	it("draws its course when it has the room and a whole period with a value", () => {
		fc.assert(
			fc.property(roomy, ({ table, env, options }) => {
				expect(stopsOf(statChart(table, options, env)).length).toBeGreaterThan(0);
			}),
		);
	});

	it("draws no number and no change for a number it does not have", () => {
		fc.assert(
			fc.property(stats, ({ table, env, options }) => {
				const scene = statChart(table, { ...options, value: null }, env);
				expect([...texts(scene, "value"), ...texts(scene, "change")]).toEqual([]);
			}),
		);
	});

	it("says it had no number exactly when its number is missing, last but for what its course is missing", () => {
		fc.assert(
			fc.property(stats, ({ table, env, options }) => {
				// The stat as given, and with its number missing: so every run meets a count above zero.
				const given = statChart(table, options, env);
				const missing = statChart(table, { ...options, value: null }, env);
				expect(noValueSaid(given.summary, "number")).toBe(missingCount(options));
				expect(noValueSaid(missing.summary, "number")).toBe(1);
				expect(missing.summary).toMatch(
					/ No value: 1 number\.(?: No value: 1 series\.)?(?: No value: [\d,]+ values?\.)?$/u,
				);
			}),
		);
	});

	it("takes an empty title of its course as no title: names its bucket as a bucket with none, in its tooltip and its summary", () => {
		fc.assert(
			fc.property(stats, tables, ({ env, options }, table) => {
				const called = emptyTitles((given) => statChart(given, options, env), table);
				expect(called.drawn).toEqual(called.owed);
			}),
		);
	});

	it("owes one change line when both numbers are finite and it has the room: a host's points written once, as a size with no sign, after its own arrow for the way it went", () => {
		fc.assert(
			fc.property(
				stats,
				roomyEnvs,
				fc.record({ value: shares, against: shares, points: pointsWriters }),
				({ table, options }, env, change) => {
					const share = { ...options, ...change, ...SHORT, measure: SHARE };
					const heads = changeHeads(statChart(table, share, env)).map((head) => head.text);
					expect(heads).toEqual([headOwed({ ...change, measure: SHARE })]);
				},
			),
		);
	});

	it("writes no percent of a number that is not above zero: its change is its arrow alone", () => {
		fc.assert(
			fc.property(stats, roomyEnvs, numbers, numbers, ({ table, options }, env, value, below) => {
				const { share: _share, ...plain } = options.measure;
				const against = -Math.abs(below);
				const below0 = { ...options, ...SHORT, measure: plain, value, against };
				const scene = statChart(table, below0, env);
				const heads = changeHeads(scene).map((head) => head.text);
				expect(heads).toEqual([arrowFor(wayAsWritten(against, value, plain))]);
			}),
		);
	});
});

/**
 * What a change is read against, named short: with it a roomy stat has the room for its change
 * line, which it gives up only when the line is wider than the picture.
 */
const SHORT = { againstLabel: "last month" };

/** A share as data has one, from a loss to past the whole, or two too close together to write apart. */
const shares = fc.oneof(
	fc.double({ min: -1, max: 2, noNaN: true }),
	fc.integer({ min: -3, max: 3 }).map((step) => 0.4 + step * 0.0001),
);

/** A measure of shares: its change is written in points, when the host says how. */
const SHARE = measure("Share", { percent: true });

/** How many numbers the stat has none of: one when its number is missing. */
const missingCount = (options: NumberStat) => (settled(options.value) === null ? 1 : 0);
