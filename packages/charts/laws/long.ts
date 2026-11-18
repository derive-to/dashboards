import * as fc from "fast-check";
import {
	type Curve,
	type Env,
	type Header,
	type Scene,
	type TimeTable,
	timeBuckets,
} from "../src/index";
import { envs, headers, measures, numbers } from "./arbitraries";

// Series far longer than any picture is wide, for the laws of what a chart draws when it has
// more buckets than pixels: thousands of buckets, a walk with a few values far off it (a spike
// a thinned path must keep), runs of missing values, values missing every few places (gaps
// narrower than a pixel), and sometimes none missing at all.

/** A repeatable stream of numbers from 0 to 1, so a long series is made from a seed and shrinks with it. */
function stream(seed: number): () => number {
	let state = seed % 2_147_483_647;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

/** The most buckets a long series has. */
const MOST = 4000;

/** What is missing from a long series: runs of places with no value, and every nth place (none for 0). */
type Missing = { holes: readonly { at: number; length: number }[]; every: number };

/** Whether a place has no value. */
const missingAt = (i: number, missing: Missing) =>
	(missing.every > 1 && i % missing.every === 1) ||
	missing.holes.some((hole) => i >= hole.at && i < hole.at + hole.length);

/** A walk of whole numbers from a seed, the spikes put in at their places, and what is missing taken out. */
function walked(
	count: number,
	how: { seed: number; spikes: readonly { at: number; value: number }[]; missing: Missing },
): (number | null)[] {
	const next = stream(how.seed);
	let value = 1000 + (how.seed % 5000);
	const spikes = new Map(how.spikes.map((spike) => [spike.at % count, spike.value]));
	return Array.from({ length: count }, (_v, i) => {
		value = Math.max(1, Math.round(value * (1 + (next() - 0.5) * 0.1)));
		return missingAt(i, how.missing) ? null : (spikes.get(i) ?? value);
	});
}

const spikes = fc.array(fc.record({ at: fc.nat(MOST - 1), value: numbers }), { maxLength: 5 });

/** Half the time nothing is missing: an unbroken line is held to the tighter count. */
const missings: fc.Arbitrary<Missing> = fc.oneof(
	{ weight: 3, arbitrary: fc.constant({ holes: [], every: 0 }) },
	{
		weight: 3,
		arbitrary: fc.record({
			holes: fc.array(
				fc.record({ at: fc.nat(MOST - 1), length: fc.integer({ min: 1, max: 400 }) }),
				{ maxLength: 4 },
			),
			every: fc.constantFrom(0, 0, 2, 3, 7),
		}),
	},
);

/** Long series over time: hundreds to thousands of days or weeks, one to three series. */
const longTables: fc.Arbitrary<TimeTable> = fc
	.record({
		grain: fc.constantFrom("day" as const, "week" as const),
		count: fc.integer({ min: 150, max: MOST }),
		running: fc.boolean(),
		measure: measures,
		seeds: fc.array(fc.integer({ min: 1, max: 2_000_000_000 }), { minLength: 1, maxLength: 3 }),
		spikes,
		missing: missings,
		before: fc.boolean(),
	})
	.map((given) => ({
		x: timeBuckets("2001-01-01", {
			grain: given.grain,
			count: given.count,
			running: given.running,
		}),
		series: given.seeds.map((seed, i) => {
			const how = { seed, spikes: i === 0 ? given.spikes : [], missing: given.missing };
			return {
				key: `s${String(i)}`,
				label: `Series ${String(i + 1)}`,
				slot: i,
				values: walked(given.count, how),
				measure: given.measure,
				...(i === 0 && given.before
					? { previous: walked(given.count, { ...how, seed: seed + 1 }) }
					: {}),
			};
		}),
	}));

/** Whether a table's series are whole: no value missing, so every line is one unbroken piece. */
export const unbroken = (table: TimeTable) =>
	table.series.every((s) => [...s.values, ...(s.previous ?? [])].every((v) => v !== null));

/** A long series in any room, under any header, drawn with any curve. */
export const longCharts = fc.record({
	table: longTables,
	env: envs,
	header: headers,
	curve: fc.constantFrom<Curve>("straight", "smooth", "step"),
});

/** One long chart: its data, its room, its header and its curve. */
export type Long = { table: TimeTable; env: Env; header: Header; curve: Curve };

/** A way of drawing a long chart. */
export type LongChart = (long: Long) => Scene;
