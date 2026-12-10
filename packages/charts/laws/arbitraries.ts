import * as fc from "fast-check";
import {
	type Env,
	type Header,
	type Measure,
	measure,
	type Points,
	type Reference,
	type TimeTable,
	tableMeasure,
	timeBuckets,
	type Value,
	type ValueIn,
} from "../src/index";

// What every law file draws its charts from: one range of sizes, one family of hard values,
// one set of names and headers. A law file adds only the shape of its own kind's data, so every
// kind is held to the same hard cases.

/** Any size from the least to the most across and down, measured as every law measures. */
export const envsWithin = (
	width: readonly [number, number],
	height: readonly [number, number],
): fc.Arbitrary<Env> =>
	fc
		.record({
			width: fc.integer({ min: width[0], max: width[1] }),
			height: fc.integer({ min: height[0], max: height[1] }),
		})
		.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

/** Any size from a thumbnail to a wide page: a chart must lay out in all of them. */
export const envs = envsWithin([120, 1600], [80, 900]);

/**
 * The size used by the scene laws for a chart with room to draw a few rows. A parts chart
 * also reserves space outside its plot for a title, subtitle and source.
 */
export const ROOMY = 240;

/** A picture with room for a plot under any header and legend, `ROOMY` by `ROOMY` at least. */
export const roomyEnvs = envsWithin([ROOMY, 1600], [ROOMY, 900]);

/** A value about one time in `oneIn`, else none: a flag or a choice a host sets now and then. */
export const sometimes = <T>(value: fc.Arbitrary<T>, oneIn: number): fc.Arbitrary<T | undefined> =>
	fc.oneof(
		// oxlint-disable-next-line unicorn/no-useless-undefined -- what it gives most times is none
		{ weight: oneIn - 1, arbitrary: fc.constant(undefined) },
		{ weight: 1, arbitrary: value },
	);

/**
 * A finite number as data has them: everyday, below zero, huge, tiny, exactly zero, and some
 * closer together than any measure writes apart (100, 100.0004, 100.0008: each $100, 100 or
 * 10,000%), so a chart meets values that read alike and must not rank, colour or call a change.
 */
export const numbers: fc.Arbitrary<number> = fc.oneof(
	{ weight: 10, arbitrary: fc.integer({ min: -2000, max: 90_000 }) },
	{ weight: 2, arbitrary: fc.double({ min: -1e12, max: 1e12, noNaN: true }) },
	{ weight: 1, arbitrary: fc.double({ min: -1e-6, max: 1e-6, noNaN: true }) },
	{ weight: 1, arbitrary: fc.constant(0) },
	{ weight: 2, arbitrary: fc.integer({ min: -3, max: 3 }).map((step) => 100 + step * 0.0004) },
);

/** A number that is not finite, as a host might send one: not a number, or endless either way. */
export const unfinite: fc.Arbitrary<number> = fc.constantFrom(
	Number.NaN,
	Number.POSITIVE_INFINITY,
	Number.NEGATIVE_INFINITY,
);

/**
 * A value as a host might send it: a number, nothing, or NaN (a failed parse). An endless one is
 * refused at its path (`test/input.test.ts`), so it is no value a chart draws.
 */
export const values: fc.Arbitrary<number | null> = fc.oneof(
	{ weight: 12, arbitrary: numbers },
	{ weight: 2, arbitrary: fc.constant(null) },
	{ weight: 1, arbitrary: fc.constant(Number.NaN) },
);

/**
 * A value as a database driver sends it: a number (below zero too), decimal text of whole cents,
 * or none.
 */
export const driverValues: fc.Arbitrary<ValueIn> = fc.oneof(
	fc.integer({ min: -500, max: 90_000 }),
	fc.integer({ min: 0, max: 999_999 }).map((cents) => (cents / 100).toFixed(2)),
	fc.constant(null),
);

/** A value with NaN taken as missing: what a chart must draw the same as. */
export const settled = (value: number | null): number | null =>
	value !== null && Number.isFinite(value) ? value : null;

/**
 * A name of any length, empty and long ones too. A name that reads NaN is a fair name, but the
 * laws look for those words in the SVG, so the generator leaves them out.
 */
export const names: fc.Arbitrary<string> = fc
	.string({ maxLength: 40 })
	.filter((name) => !/NaN|undefined|Infinity/u.test(name));

/** All three lines of a header, the title long enough that a narrow chart cuts it. */
export const LONG_HEADER: Header = {
	title: "A title long enough that a narrow chart must cut it short",
	subtitle: "And what it shows",
	source: "Where it came from",
};

/** No header, a title alone, or all three lines, the title long enough to be cut. */
export const headers = fc.constantFrom<Header>({}, { title: "A title" }, LONG_HEADER);

/** Money, a rate, a count or a plain number, with or without a better way. */
export const measures: fc.Arbitrary<Measure> = fc
	.record({
		style: fc.constantFrom({ currency: "USD" }, { percent: true }, { whole: true }, {}),
		better: fc.option(fc.constantFrom("up" as const, "down" as const), { nil: undefined }),
	})
	.map(({ style, better }) =>
		measure("Value", { ...style, ...(better === undefined ? {} : { better }) }),
	);

/**
 * The rows of a chart of rows: usually a few, sometimes far more than any chart has room for
 * (so some are left out and counted), sometimes none. Every chart of rows draws from this.
 */
export const rowsOf = <T>(row: fc.Arbitrary<T>): fc.Arbitrary<T[]> =>
	fc.oneof(
		{ weight: 6, arbitrary: fc.array(row, { minLength: 1, maxLength: 12 }) },
		{ weight: 2, arbitrary: fc.array(row, { minLength: 30, maxLength: 120 }) },
		{ weight: 1, arbitrary: fc.constant<T[]>([]) },
	);

/**
 * A host's writer of a size in points ("4 pts", "4.0 pts"): whole points or tenths of one,
 * never below zero and never with a sign (the chart's own arrow says which way).
 */
export const pointsWriters: fc.Arbitrary<Points> = fc.constantFrom(
	(size: number) => `${String(Math.round(size * 100))} pts`,
	(size: number) => `${(size * 100).toFixed(1)} pts`,
);

/** A line a host asks to be drawn at a value, with its name: any number, any name. */
export const references: fc.Arbitrary<Reference> = fc.record({
	value: numbers,
	label: names,
});

/** A palette slot as a host might send it: far past the palette's six, and below zero. */
const slots: fc.Arbitrary<number> = fc.integer({ min: -3, max: 20 });

/** A palette place the newer kinds take: a whole number from the first place to the last. */
export const placeSlots: fc.Arbitrary<number> = fc.integer({ min: 0, max: 5 });

/** A palette slot as a host might send it, a number that is not finite too: the first place's. */
export const anySlots: fc.Arbitrary<number> = fc.oneof(
	{ weight: 6, arbitrary: slots },
	{ weight: 1, arbitrary: unfinite },
);

const ROW = { minLength: 40, maxLength: 40 };

/** A host's own words for some values, place for place: any name, an empty one, or none. */
const hostTexts = fc.option(fc.array(fc.option(names, { nil: undefined }), ROW), {
	nil: undefined,
});

/** A colour a host gives a series or a row over the palette's: a colour of its own, or a token. */
export const colors = fc.option(fc.constantFrom("#7c3aed", "--dd-series-3", "currentColor"), {
	nil: undefined,
});

/** One series as a host might send it: its values, sometimes its own words and its own colour. */
const seriesGiven = fc.record({ values: fc.array(values, ROW), texts: hostTexts, color: colors });

/**
 * Series over time: any number of buckets, some skipped (a gap a line must not cross), a period
 * still running or one the data starts late into (or both, when the first is the running last),
 * a comparison period, and slots as a host
 * might send them (far past the palette, below zero). A host sometimes sends its own words for
 * the values and the buckets (empty ones and missing ones too, which the calendar names), its
 * own colours, and Other as any one of several series (which may bring a colour of its own too).
 */
export const tables: fc.Arbitrary<TimeTable> = fc
	.record({
		grain: fc.constantFrom("day" as const, "week" as const, "month" as const),
		count: fc.integer({ min: 0, max: 40 }),
		running: fc.boolean(),
		late: fc.boolean(),
		measure: measures,
		skips: fc.array(fc.integer({ min: 1, max: 38 }), { maxLength: 4 }),
		series: fc.array(seriesGiven, { minLength: 1, maxLength: 7 }),
		before: fc.option(fc.array(values, ROW), { nil: undefined }),
		names: fc.array(names, { minLength: 7, maxLength: 7 }),
		slots: fc.array(slots, { minLength: 7, maxLength: 7 }),
		titles: fc.option(fc.array(fc.option(names, { nil: undefined }), ROW), { nil: undefined }),
		other: fc.option(fc.nat({ max: 6 }), { nil: undefined }),
	})
	.map((given) => {
		const all = timeBuckets("2025-03-09", {
			grain: given.grain,
			count: given.count,
			running: given.running,
			late: given.late,
		});
		// No skip is the first bucket, so a late start is never skipped.
		const keep = (i: number) => !given.skips.includes(i);
		const row = <T>(list: readonly T[]) => list.slice(0, given.count).filter((_v, i) => keep(i));
		// Other is one of several series, wherever the host put it: never the only one.
		const several = given.series.length > 1;
		return {
			x: {
				...all,
				buckets: all.buckets.filter((_b, i) => keep(i)),
				...(given.titles === undefined ? {} : { titles: row(given.titles) }),
			},
			series: given.series.map((one, i) => ({
				key: `s${String(i)}`,
				label: given.names[i] ?? "",
				slot: given.slots[i] ?? i,
				values: row(one.values),
				measure: given.measure,
				...(one.texts === undefined ? {} : { texts: row(one.texts) }),
				...(one.color === undefined ? {} : { color: one.color }),
				...(several && i === given.other ? { other: true } : {}),
				...(i === 0 && given.before !== undefined ? { previous: row(given.before) } : {}),
			})),
		};
	});

/** The table with every value that is not finite taken as missing. */
export const settledTable = (table: TimeTable): TimeTable => ({
	...table,
	series: table.series.map(({ previous, ...s }) => ({
		...s,
		values: s.values.map((v) => settled(v)),
		...(previous === undefined ? {} : { previous: previous.map((v) => settled(v)) }),
	})),
});

/**
 * Rows as a host names them: some with a key of their own (no two alike), the rest known by
 * their label alone, which two rows may share. Every kind of rows, steps or points is keyed
 * this way, so "two things with one label" comes up in each.
 */
export const keyed = <T extends { label: string }>(
	rows: fc.Arbitrary<T[]>,
): fc.Arbitrary<(T & { key?: string })[]> =>
	fc
		.tuple(rows, fc.array(fc.boolean(), { minLength: 200, maxLength: 200 }))
		.map(([list, own]) =>
			list.map((row, i) => (own[i] === true ? { ...row, key: `#${String(i)}` } : row)),
		);

/**
 * Rows keyed as a host keys them (`keyed`), but no two with one key: a row whose key one before
 * it has is given a key of its own. Two may still share a label. The kinds of a whole refuse
 * twins, since a part is found by its key, so their laws draw from these.
 */
export const twinless = <T extends { label: string }>(
	rows: fc.Arbitrary<T[]>,
): fc.Arbitrary<(T & { key?: string })[]> => keyed(rows).map((list) => keyedApart(list));

/** Rows with a key of its own given to each whose key one before it has: no two of one key. */
export function keyedApart<T extends { label: string; key?: string }>(list: readonly T[]): T[] {
	const taken = new Set<string>();
	return list.map((row, i) => {
		let key = row.key ?? row.label;
		const twin = taken.has(key);
		while (taken.has(key)) key = `${key}#${String(i)}`;
		taken.add(key);
		return twin ? { ...row, key } : row;
	});
}

/** A stack of rows "R0" on by parts "P0" on, each value at its place in a table, or missing. */
export const gridOf = (rows: number, parts: number, table: readonly (readonly Value[])[]) => ({
	rows: Array.from({ length: rows }, (_r, r) => ({ label: `R${String(r)}` })),
	parts: Array.from({ length: parts }, (_p, p) => ({ label: `P${String(p)}` })),
	values: Array.from({ length: rows }, (_r, r) =>
		Array.from({ length: parts }, (_p, p) => table[r]?.[p] ?? null),
	),
});
