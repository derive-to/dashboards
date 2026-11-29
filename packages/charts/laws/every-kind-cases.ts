import {
	type Env,
	type Header,
	type Measure,
	measure,
	type Named,
	type Scene,
	type TimeTable,
	tableMeasure,
	timeBuckets,
	type Value,
	type Words,
} from "../src/index";

// What every kind is drawn from in the laws every kind keeps, and in the examples: the room, a
// measure in dollars, series over months, the words of another language, and the shape of one
// kind's cases, for a kind over time and a kind of rows. The examples' helpers draw from these,
// so each is made once.

export const revenue = measure("Revenue", { currency: "USD" });
export const env: Env = { width: 640, height: 320, measure: tableMeasure, locale: "en-US" };

/** The same room, another size. */
export const sized = (width: number, height: number): Env => ({ ...env, width, height });

/**
 * How series from January 2026 are made: their buckets' grain, whether the last is still
 * running and whether the data starts late into the first, their measure, their names.
 */
type From = {
	grain?: "day" | "month";
	running?: boolean;
	late?: boolean;
	measure?: Measure;
	named?: readonly Named[];
};

/**
 * Series from January 2026, one row of values each: by month unless told, keyed s0, s1 and
 * called Series 1, Series 2 unless named, in dollars unless told.
 */
export function fromJanuary(rows: readonly (readonly Value[])[], how: From = {}): TimeTable {
	return {
		x: timeBuckets("2026-01-01", {
			grain: how.grain ?? "month",
			count: rows[0]?.length ?? 0,
			running: how.running === true,
			late: how.late === true,
		}),
		series: rows.map((values, i) => ({
			key: how.named?.[i]?.key ?? `s${String(i)}`,
			label: how.named?.[i]?.label ?? `Series ${String(i + 1)}`,
			slot: i,
			values,
			measure: how.measure ?? revenue,
		})),
	};
}

/** Every word a chart draws, in another language. */
export const GERMAN: Words = {
	soFar: "bisher",
	before: (value) => `vorher ${value}`,
	versus: (what) => `gegenüber ${what}`,
	partial: "Teil des Zeitraums",
	more: (count) => `und ${String(count)} weitere`,
	other: "Andere",
	holds: (count) => `Andere (${String(count)})`,
	share: "Anteil am Ganzen",
	otherPlus: (other, count) => `${other} +${String(count)}`,
	belowZero: "unter null, nicht gezeichnet",
	total: (value) => `Summe ${value}`,
	noRows: "Keine Zeilen",
	everyMissing: "Jeder Wert fehlt",
	noneAbove: "Kein Wert über null",
	notWhole: "Diese Werte ergeben kein Ganzes",
	shareOfValued: "Anteil an denen mit Wert",
	ofValued: (percent) => `${percent} derer mit Wert`,
	unshared: "kein Wert, nicht in den Anteilen",
	notInShares: (named, more) =>
		`Kein Wert, nicht in den Anteilen: ${[...named, ...(more > 0 ? [`${String(more)} weitere`] : [])].join(", ")}`,
	tooSmall: "zu klein zum Zeichnen",
	shareOfAbove: "Anteil an denen über null",
	ofAbove: (percent) => `${percent} derer über null`,
	belowZeros: (named, more) =>
		`Unter null: ${[...named, ...(more > 0 ? [`${String(more)} weitere`] : [])].join(", ")}`,
	zeros: (named, more) =>
		`Null: ${[...named, ...(more > 0 ? [`${String(more)} weitere`] : [])].join(", ")}`,
	tooSmalls: (named, more) =>
		`Zu klein zum Zeichnen: ${[...named, ...(more > 0 ? [`${String(more)} weitere`] : [])].join(", ")}`,
	noRoom: "Zu klein zum Zeichnen",
	atLeast: (value) => `mindestens ${value}`,
	noValues: (named, more) =>
		`Ohne Wert: ${[...named, ...(more > 0 ? [`${String(more)} weitere`] : [])].join(", ")}`,
	unvalued: "kein Wert",
	noPaths: (named, more) =>
		`Ohne Pfad: ${[...named, ...(more > 0 ? [`${String(more)} weitere`] : [])].join(", ")}`,
	pathless: "ohne Pfad",
	dotArea: (name) => `Punktfläche: ${name}`,
	noSize: (name) => `ohne ${name}`,
	ringNoSize: (name) => `Ring: ohne ${name}`,
	sizeBelow: (name) => `${name} unter null`,
	ringSizeBelow: (name) => `Ring: ${name} unter null`,
	funnel: {
		continues: (percent) => `${percent} gehen weiter`,
		largestDrop: "größter Verlust",
		ofAll: (percent) => `${percent} von allen`,
		ofFirstStep: (percent) => `${percent} des ersten Schritts`,
		ofStepBefore: (percent) => `${percent} des Schritts davor`,
	},
	waterfall: { runningTotal: (value) => `Zwischensumme ${value}` },
	histogram: { count: "Anzahl", range: (from, to) => `${from} bis ${to}` },
	flow: {
		link: (from, to) => `${from} nach ${to}`,
		ofAll: "Anteil an allem",
		ofSource: "Anteil an der Quelle",
	},
	swarm: {
		median: "Median",
		dashed: "Gestrichelte Linien: Median",
		ungrouped: "Ohne Gruppe",
		group: "Gruppe",
		noValue: (count) => `Ohne Wert: ${String(count)} ${count === 1 ? "Punkt" : "Punkte"}`,
		unit: "Punkte",
		perDot: (count, unit) => `Jeder Punkt steht für ${String(count)} ${unit}`,
		perDotShort: (count) => `${String(count)} je Punkt`,
		fewer: "ein Ring steht für weniger",
		handful: (count, unit) => `${String(count)} ${unit}`,
	},
};

/** The header every kind is drawn under, unless a law asks for another. */
export const HEADER: Header = { title: "Revenue by plan" };

/**
 * One kind on its small input. `headed` draws it under the header given (a stat's header is its
 * title alone), and `draw` under `HEADER`. `twins` draws two things of one label and different keys, and
 * says where they must part and how many keys each place holds apart: so many stops, or two
 * items in every stop. `from` draws the kind from a list of values, in a measure: one row, step, point,
 * cell or bucket for each. A kind with nothing that has a label to share leaves `twins` out.
 */
export type Kind = {
	headed: (header: Header, env: Env) => Scene;
	draw: (env: Env) => Scene;
	missing: (env: Env) => Scene;
	empty: (env: Env) => Scene;
	/**
	 * What a kind names, in rows and in nothing else, when every value is missing: each thing
	 * given and why it has no mark. A kind with none is its header alone.
	 */
	missingNamed?: readonly string[];
	/** Known dates that keep their own missing-value mark and stop. */
	missingDates?: readonly string[];
	/**
	 * The one line a kind writes under its header, in English, when it has no rows (`empty`) or
	 * every value is missing (`missing`), saying why it draws nothing. A kind with none for a
	 * case is its header alone there.
	 */
	why?: { empty: string; missing?: string };
	twins?: { draw: (env: Env) => Scene; apart: "stops" | "items"; count: number };
	from: (values: readonly Value[], measure: Measure, env: Env) => Scene;
};

/** Series over months from January 2026, the last still running, the first with a period before. */
export function months(
	rows: readonly (readonly Value[])[],
	how: { named?: readonly Named[]; measure?: Measure } = {},
): TimeTable {
	const given = fromJanuary(rows, { ...how, running: true });
	const before = (values: readonly Value[]) => values.map((v) => (v === null ? null : v - 1));
	return {
		...given,
		series: given.series.map((s, i) => (i === 0 ? { ...s, previous: before(s.values) } : s)),
	};
}

const BOTH = [
	[10, 12, 15, 9],
	[4, null, 6, 3],
];
const TWINS = [
	{ label: "EU", key: "eu-west" },
	{ label: "EU", key: "eu-east" },
];

type TimeDraw = (table: TimeTable, header: Header, env: Env) => Scene;

/** A kind over time: the same series drawn every way; two series named EU part by their keys. */
export const timeKind = (
	chart: TimeDraw,
	apart: { by: "stops" | "items"; count: number },
): Kind => ({
	headed: (h, e) => chart(months(BOTH), h, e),
	draw: (e) => chart(months(BOTH), HEADER, e),
	missing: (e) => chart(months(BOTH.map((row) => row.map(() => null))), HEADER, e),
	// No bucket at all: the series are there, so their measure is known, with no value to have.
	empty: (e) => chart(months([[], []]), HEADER, e),
	twins: {
		draw: (e) =>
			chart(
				months(
					BOTH.map((row) => row.map((v) => v ?? 1)),
					{ named: TWINS },
				),
				HEADER,
				e,
			),
		apart: apart.by,
		count: apart.count,
	},
	from: (values, of, e) => chart(months([values], { measure: of }), HEADER, e),
});

/** Two rows that share a label and not a key. */
const twinsOf = <R extends Named>(row: R): R[] => [
	{ ...row, label: "A", key: "first" },
	{ ...row, label: "A", key: "second" },
];

/** A kind of rows drawn from some rows, in a measure (dollars unless told), under a header (`HEADER` unless told). */
type RowDraw<R> = (rows: readonly R[], env: Env, measure?: Measure, header?: Header) => Scene;

/** A kind of rows: some rows, the same rows with no value, none, two of one label, and a row a value. */
export function rowKind<R extends Named>(
	chart: RowDraw<R>,
	rows: readonly [R, ...R[]],
	how: { blank: (row: R) => R; make: (value: Value, i: number, all: readonly Value[]) => R },
): Kind {
	return {
		headed: (h, e) => chart(rows, e, undefined, h),
		draw: (e) => chart(rows, e),
		missing: (e) =>
			chart(
				rows.map((row) => how.blank(row)),
				e,
			),
		empty: (e) => chart([], e),
		twins: { draw: (e) => chart(twinsOf(rows[0]), e), apart: "stops", count: 2 },
		from: (values, of, e) =>
			chart(
				values.map((value, i) => how.make(value, i, values)),
				e,
				of,
			),
	};
}
