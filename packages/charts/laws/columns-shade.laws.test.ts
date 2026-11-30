import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	ChartInputError,
	columnChart,
	type Env,
	fillPaint,
	type Measure,
	pairKey,
	type Scene,
	type TimeTable,
} from "../src/index";
import { RAMP as HEAT_RAMP } from "../src/marks/shade";
import { ROOMY, settled, settledTable } from "./arbitraries";
import { readsOf } from "./drawn";
import { columnsOffData } from "./drawn-columns";
import { columnsOwed } from "./merged";
import { of, pastWords, stopsOf, strengthIn, texts } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { anyValue, charts, columnLook } from "./time";
import { adding, asShares } from "./time-shares";

/**
 * Columns shaded by their value keep every law of a chart, and their own: each column of a whole
 * period is as strong as its value is far from zero, on one hue, from the least strength at zero
 * to the deepest at the value furthest from zero, so one further from zero is never paler and
 * none is paler than the least; a column of a period that is not whole is drawn as it is
 * unshaded; no column's height moves; the key is the ramp the columns are filled by, between the
 * two ends it names; the words are the unshaded chart's; and two series or more are refused.
 */

/** The house's numbers a shaded column and its key are judged by, stated here apart from `src`. */
const LEAST_STRENGTH = 0.3;
const DEEPEST = 1;
const PARTIAL = 0.55;
/**
 * The key's ramp is the heatmap's: read off the heatmap's own, so a change to one that the other
 * does not follow fails here.
 */
const RAMP = { width: HEAT_RAMP.width, steps: HEAT_RAMP.steps };
const TICK = { size: 11, weight: 500 };
/** The room between the ramp and each of the two numbers beside it. */
const BESIDE = 7;

/** How far two strengths may differ and be one: far under anything a picture shows. */
const SAME = 1e-9;

/** The strength the rule owes a column `along` the way from zero to the value furthest from it: evenly. */
const strengthAt = (along: number) => LEAST_STRENGTH + (DEEPEST - LEAST_STRENGTH) * along;

/** The table with its first series alone: what a shaded chart draws. */
const alone = (table: TimeTable): TimeTable => ({ ...table, series: table.series.slice(0, 1) });

/** A way of standing one series' columns, the table it is given, and the table its columns are owed from. */
type Way = {
	arrange: "stacked" | "grouped" | "share";
	stacked: boolean;
	given: (table: TimeTable) => TimeTable;
	reads: (given: TimeTable) => TimeTable;
};

const WAYS: readonly Way[] = [
	{ arrange: "stacked", stacked: true, given: (t) => adding(alone(t)), reads: (t) => t },
	{ arrange: "grouped", stacked: false, given: alone, reads: (t) => t },
	{ arrange: "share", stacked: true, given: (t) => adding(alone(t)), reads: asShares },
];

const ways = fc.constantFrom(...WAYS);

/** How a chart is asked to look, as the charts over time are asked. */
type Looked = Parameters<typeof columnLook>[0];

/** A column as the data owes it: its key, its value, and whether its period is whole. */
type Column = { key: string; value: number; whole: boolean };

/**
 * The columns a chart owes for a table, as it draws them in its plot (`columnsOwed`: a bucket a
 * column, or the average of several). A period the data covers part of is the table's first or
 * its last, so the column that is not whole is the first or the last.
 */
function columnsIn(given: TimeTable, owed: TimeTable): Column[] {
	const [series] = owed.series;
	if (series === undefined) return [];
	const late = given.x.buckets[0]?.partial !== undefined;
	const running = given.x.buckets.at(-1)?.partial !== undefined;
	const last = owed.x.buckets.length - 1;
	return owed.x.buckets.flatMap((bucket, i) => {
		const value = settled(series.values[i] ?? null);
		const whole = !((i === 0 && late) || (i === last && running));
		return value === null ? [] : [{ key: pairKey(series.key, bucket.label), value, whole }];
	});
}

/** Of two values, the one further from zero; of two as far, the one above it. */
const further = (a: number, b: number) =>
	Math.abs(b) > Math.abs(a) || (Math.abs(b) === Math.abs(a) && b > a) ? b : a;

/** The value furthest from zero among the columns of whole periods; none when there is no such column. */
function furthestOf(columns: readonly Column[]): number | undefined {
	const [first, ...rest] = columns.filter((column) => column.whole).map((column) => column.value);
	return first === undefined ? first : rest.reduce((far, value) => further(far, value), first);
}

/** How far along the way from zero to the furthest a value is. */
const alongOf = (value: number, furthest: number) =>
	furthest === 0 ? 0 : Math.abs(value) / Math.abs(furthest);

/** A shaded chart drawn one way, with what its data owes it: nothing for a chart that is its header and its words. */
function shaded(table: TimeTable, look: Looked, env: Env, way: Way) {
	const given = way.given(table);
	const options = { ...columnLook(look), arrange: way.arrange };
	const scene = columnChart(given, { ...options, shade: true }, env);
	const owed = columnsOwed(way.reads(given), scene, way.stacked);
	const columns = pastWords(scene).length === 0 ? [] : columnsIn(given, owed);
	return { scene, given, owed, columns, furthest: furthestOf(columns), options };
}

/** Each bar drawn, with the column it stands for. */
function barsOf(scene: Scene, columns: readonly Column[]) {
	const byKey = new Map(columns.map((column) => [column.key, column]));
	return of(scene, "bar", "rect").map((bar) => ({
		key: String(bar.key),
		strength: strengthIn(bar),
		fill: fillPaint(bar.fill),
		column: byKey.get(bar.key ?? ""),
	}));
}

/**
 * Every bar not as strong as its column owes: the rule's strength for a whole period, the
 * unshaded strength for one that is not. A bar of no column is a fault.
 */
function offStrength(scene: Scene, columns: readonly Column[], furthest: number | undefined) {
	return barsOf(scene, columns).flatMap(({ key, strength, column }) => {
		if (column === undefined) return [`${key}: a bar of no column`];
		const owed =
			column.whole && furthest !== undefined
				? strengthAt(alongOf(column.value, furthest))
				: PARTIAL;
		return Math.abs(strength - owed) <= SAME
			? []
			: [`${key} (${String(column.value)}) is drawn at ${String(strength)}, owed ${String(owed)}`];
	});
}

/** The bars of whole periods, each by how far its value is from zero, the nearest first. */
const wholeBars = (scene: Scene, columns: readonly Column[]) =>
	barsOf(scene, columns)
		.flatMap(({ key, strength, column }) =>
			column?.whole === true ? [{ key, far: Math.abs(column.value), strength }] : [],
		)
		.toSorted((a, b) => a.far - b.far || a.strength - b.strength);

/**
 * The two ends a key names, as a measure writes them: short, or in full where short they read
 * alike; none where they read alike even so, or there is no value furthest from zero.
 */
function endsWritten(
	furthest: number | undefined,
	reads: Pick<Measure, "tick" | "text"> | undefined,
): readonly [string, string] | undefined {
	if (furthest === undefined || reads === undefined) return undefined;
	return [reads.tick, reads.text]
		.map((write): readonly [string, string] => [write(0), write(furthest)])
		.find(([zero, far]) => zero !== far);
}

/** The steps of a key's ramp: the legend's rectangles that stand for no series. */
const stepsOf = (scene: Scene) => of(scene, "legend", "rect").filter((n) => n.key === undefined);

/** The words of a key: the legend's last two texts, beside its ramp; none for a scene with no ramp. */
const keyWords = (scene: Scene) =>
	stepsOf(scene).length === 0 ? [] : texts(scene, "legend").slice(-2);

/**
 * Every way a key is not the one its data owes: drawn with words other than its two ends, drawn
 * where the ends have no room across, or left out of a roomy picture that has the ends and the
 * room for them.
 */
function keyOff(scene: Scene, words: readonly [string, string] | undefined, env: Env): string[] {
	const wide = (text: string) => env.measure(text, TICK);
	const fits =
		words !== undefined && wide(words[0]) + wide(words[1]) + RAMP.width + 2 * BESIDE <= env.width;
	const said = keyWords(scene);
	const roomy = env.width >= ROOMY && env.height >= ROOMY;
	if (said.length === 0) return fits && roomy ? [`no key for ${JSON.stringify(words)}`] : [];
	return fits && JSON.stringify(said) === JSON.stringify(words)
		? []
		: [`a key of ${JSON.stringify(said)}, owed ${JSON.stringify(fits ? words : [])}`];
}

/** The field a refusal names; nothing for a chart that is drawn. */
function refusalOf(draw: () => unknown): string | undefined {
	try {
		draw();
		return undefined;
	} catch (error) {
		return error instanceof ChartInputError ? error.field : "not an input error";
	}
}

sceneLaws(
	fc
		.record({ chart: charts, way: ways })
		.map(({ chart: { table, env, header, look }, way }): Drawn => {
			const draw = (given: TimeTable) => shaded(given, { ...header, ...look }, env, way).scene;
			return {
				env,
				draw: () => draw(table),
				settled: () => draw(settledTable(table)),
				some: anyValue(way.reads(way.given(table))),
			};
		}),
);

describe("columns shaded by their value", () => {
	it("draw each column of a whole period as strong as its value is far from zero, three tenths at zero and the deepest at the furthest, and one of a period that is not whole as it is unshaded", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const { scene, columns, furthest } = shaded(table, { ...header, ...look }, env, way);
				expect(offStrength(scene, columns, furthest)).toEqual([]);
			}),
		);
	});

	it("never draw a column further from zero paler than one nearer, and draw the furthest deeper than any at half its distance or less", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const { scene, columns } = shaded(table, { ...header, ...look }, env, way);
				const whole = wholeBars(scene, columns);
				const deepest = whole.at(-1) ?? { far: 0, strength: 0 };
				const paler = whole.filter((bar, i) => bar.strength < (whole[i - 1]?.strength ?? 0) - SAME);
				// Where every value is zero, none is at half another's distance: all are at one.
				const asDeep = whole.filter(
					(bar) =>
						deepest.far > 0 && bar.far <= deepest.far / 2 && bar.strength >= deepest.strength,
				);
				expect([paler, asDeep]).toEqual([[], []]);
			}),
		);
	});

	it("draw no column paler than the least strength, nor one deeper than the deepest", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const { scene, columns } = shaded(table, { ...header, ...look }, env, way);
				const off = barsOf(scene, columns).filter(
					({ strength }) => strength < LEAST_STRENGTH - SAME || strength > DEEPEST + SAME,
				);
				expect(off).toEqual([]);
			}),
		);
	});

	it("keep every column as tall as its value, counted from zero as its strength is", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const { scene, owed } = shaded(table, { ...header, ...look }, env, way);
				expect(columnsOffData(scene, owed, way.stacked)).toEqual([]);
			}),
		);
	});

	it("say what the unshaded chart says: its summary, and every bucket's title and values", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const { scene, given, options } = shaded(table, { ...header, ...look }, env, way);
				const plain = columnChart(given, options, env);
				const said = (drawn: Scene) =>
					stopsOf(drawn).map((stop) => [stop.key, stop.title, stop.items.map((i) => i.value)]);
				expect(scene.summary).toBe(plain.summary);
				expect(said(scene)).toEqual(said(plain));
			}),
		);
	});
});

describe("the key of shaded columns", () => {
	it("is a ramp of five steps of the columns' hue, each filled as a column that far along is, as wide as the heatmap's", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const { scene, columns } = shaded(table, { ...header, ...look }, env, way);
				const steps = stepsOf(scene);
				const hues = [...new Set(barsOf(scene, columns).map((bar) => bar.fill))];
				expect([0, RAMP.steps]).toContain(steps.length);
				expect(steps.map((step) => [fillPaint(step.fill)])).toEqual(steps.map(() => hues));
				expect(steps.map((step) => strengthIn(step))).toEqual(
					steps.map((_step, i): unknown => expect.closeTo(strengthAt(i / (RAMP.steps - 1)), 9)),
				);
				expect(steps.map((step) => step.width)).toEqual(
					steps.map((): unknown => expect.closeTo(RAMP.width / RAMP.steps, 9)),
				);
			}),
		);
	});

	it("names zero and the value furthest from zero among the whole periods, and is drawn wherever a roomy picture has the two to name and the width for them", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const { scene, owed, furthest } = shaded(table, { ...header, ...look }, env, way);
				expect(keyOff(scene, endsWritten(furthest, readsOf(owed)), env)).toEqual([]);
			}),
		);
	});
});

describe("what shaded columns refuse", () => {
	it("two series or more, however they are arranged; one series is drawn", () => {
		fc.assert(
			fc.property(charts, ways, ({ table, env, header, look }, way) => {
				const options = { ...columnLook({ ...header, ...look }), arrange: way.arrange };
				const refused = refusalOf(() => columnChart(table, { ...options, shade: true }, env));
				expect(refused).toBe(table.series.length > 1 ? "shade" : undefined);
			}),
		);
	});
});
