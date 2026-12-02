import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type BarOptions,
	type BarRow,
	type Box,
	barChart,
	keyOf,
	type Measure,
	MUTED,
	measure,
	OTHER,
	type Points,
	pairKey,
	type Reference,
	type Scene,
	SURFACE,
	type TextNode,
	THEMES,
	type Value,
} from "../src/index";
import {
	envsWithin,
	measures,
	pointsWriters,
	ROOMY,
	references,
	roomyEnvs,
	settled,
} from "./arbitraries";
import { apartSlots, bars, rekeyed, settledRow } from "./bars-cases";
import { offPaint } from "./bars-marks";
import { noZero, owed, reach } from "./drawn";
import { env as ROOM } from "./every-kind-cases";
import { LEAST_BAR, lengthsOff, numbersUneven } from "./row-bars";
import { of, stopsOf, textBoxes } from "./scene";
import { offScale } from "./scene-data";
import { type Drawn, sceneLaws } from "./scene-laws";
import {
	acrossZero,
	arrowFor,
	barsFromZero,
	paintFor,
	palette,
	percentRead,
	signIn,
	wayAsWritten,
	wayFromLevel,
} from "./scene-reads";
import { ticksAlong } from "./scene-ticks";

/**
 * The three options of ranked bars keep every law of a chart, for any rows (`bars-cases.ts`),
 * and each its own. A goal: band and bar on one scale from zero, the gap written as the row's
 * two numbers read, judged only where the measure says which way is better, and no band for a
 * limit. Names inside: a name readable on its pale bar in both themes, never over the numbers,
 * and a rule along every bar's foot. A level: each bar as long as its difference, the axis in
 * differences, room on both sides, and side, sign and colour agreeing.
 */

type Rows = readonly BarRow<Value>[];
type Given = { rows: Rows; env: typeof ROOM; options: BarOptions };

/** A host's writer of points, now and then. */
const somePoints = fc.option(pointsWriters, { nil: undefined });

/** Ranked bars with a goal for each row: any rows, some with one, in any measure, points told or not. */
const goals: fc.Arbitrary<Given> = fc.tuple(bars, somePoints).map(([given, points]) => ({
	...given,
	options: { ...given.options, goal: true, ...(points === undefined ? {} : { points }) },
}));

/** A row with nothing below zero: its value and what it is read against, each as far from zero as given. */
const upward = ({ against, ...row }: BarRow<Value>): BarRow<Value> => ({
	...row,
	value: row.value === null ? null : Math.abs(row.value),
	...(against === undefined ? {} : { against: Math.abs(against) }),
});

/** Ranked bars with their names inside: any rows, none below zero. */
const insides: fc.Arbitrary<Given> = bars.map((given) => ({
	...given,
	rows: given.rows.map((row) => upward(row)),
	options: { ...given.options, names: "inside" as const },
}));

/** Ranked bars read around a level: any rows with no tick of their own, any level, points told or not. */
const arounds: fc.Arbitrary<Given & { around: Reference }> = fc
	.tuple(bars, references, somePoints)
	.map(([given, around, points]) => ({
		...given,
		rows: given.rows.map(({ against: _against, ...row }) => row),
		around,
		options: { ...given.options, around, ...(points === undefined ? {} : { points }) },
	}));

/**
 * A difference from a level of any size down to a millionth, either sign, or none: most are
 * smaller than the two values print apart ("12%" and "12%") and some are still written (0.6 pts).
 */
const nudges = fc.oneof(
	fc.constant(0),
	fc
		.tuple(fc.double({ min: -9, max: 9, noNaN: true }), fc.integer({ min: -6, max: 0 }))
		.map(([size, power]) => size * 10 ** power),
);

/** Ranked bars read around a level whose rows' values lie near it: each its own nudge off the level. */
const nearArounds = fc
	.tuple(arounds, fc.array(nudges, { minLength: 1, maxLength: 12 }))
	.map(([given, near]) => ({
		...given,
		rows: given.rows.map((row, i) =>
			row.value === null
				? row
				: { ...row, value: given.around.value + (near[i % near.length] ?? 0) },
		),
	}));

/** How many runs the count of rows near the level takes: enough that no seed meets none. */
const NEAR_RUNS = 1000;

/** Bars around a level of either kind: any rows, or rows near the level. */
const leveled = fc.oneof(arounds, nearArounds);

const draw = ({ rows, options, env }: Given) => barChart(rows, options, env);

/** Some bars as the laws of every chart read them. */
const drawnOf = (given: Given, valuesUnder = false): Drawn => ({
	env: given.env,
	draw: () => draw(given),
	settled: () => draw({ ...given, rows: given.rows.map((row) => settledRow(row)) }),
	some: given.rows.some((row) => settled(row.value) !== null),
	...(valuesUnder ? { valuesUnder } : {}),
});

/** The rows each with a key of its own and none in focus: so each mark is paired with one row. */
function apart(given: Given) {
	const { focus: _focus, ...options } = given.options;
	return { rows: given.rows.map((row, i) => ({ ...row, key: `#${String(i)}` })), options };
}

/** The rows a scene drew, by its stops' keys, from the rows given: rows' keys must be their own. */
function rowsDrawn(scene: Scene, rows: Rows): BarRow<Value>[] {
	const keys = new Set(stopsOf(scene).map((stop) => stop.key));
	return rows.filter((row) => keys.has(keyOf(row)));
}

/** A row's goal: what it is read against, when that is a finite number. */
const goalOf = (row: BarRow<Value>) => settled(row.against ?? null);

/** What a chart of bars is read by: its measure, and how its host writes points. */
type Read = { measure: Measure; points?: Points | undefined };

/**
 * Every band or bar of a chart of goals not as long from zero as its row's goal or value, on one
 * scale: each paired by its row's key with the number it stands for, read whole from the zero
 * line. A row with a value and a goal owes a band, unless the measure is better down, which owes
 * none: a band drawn there, or one missing elsewhere, is a failure.
 */
function bandsOff(scene: Scene, rows: Rows, reads: Measure): string[] {
	const banded = reads.better !== "down";
	const data = owed(
		scene,
		rowsDrawn(scene, rows).flatMap((row) => {
			const value = settled(row.value);
			const goal = goalOf(row);
			if (value === null) return [];
			const bar = { key: pairKey(keyOf(row), "value"), value };
			return goal === null || !banded
				? [bar]
				: [bar, { key: pairKey(keyOf(row), "goal"), value: goal }];
		}),
	);
	const [zero] = of(scene, "zero", "line");
	if (zero === undefined) return noZero(data);
	const from = { zero: zero.x1, least: LEAST_BAR };
	const read = (part: "bar" | "band", end: string) => {
		const whole = barsFromZero(of(scene, part, "rect"), from);
		const marks = whole.marks.map((mark) => ({ ...mark, key: pairKey(mark.key ?? "", end) }));
		return { marks, adrift: whole.adrift };
	};
	const drawn = [read("bar", "value"), read("band", "goal")];
	const values = rows.flatMap((row) => [row.value, row.against ?? null]);
	return [
		...drawn.flatMap((one) => one.adrift),
		...lengthsOff(
			drawn.flatMap((one) => one.marks),
			data,
			{ values, reads },
		),
	];
}

/**
 * How far a value is from its goal, as a chart of goals owes it written, with no sign: a share's
 * in points when the host says how, and not at all when it does not; any other measure's as a
 * percent of the goal when the goal is above zero and that percent is a number, else the plain
 * difference.
 */
function sizeOwed(value: number, goal: number, read: Read): string | undefined {
	const far = Math.abs(value - goal);
	if (read.measure.share === true) return read.points?.(far);
	const ratio = far / goal;
	return goal > 0 && Number.isFinite(ratio) ? percentRead(ratio) : read.measure.text(far);
}

/**
 * The gap a row owes after its value, from the row given: the arrow of the way its value stands
 * to its goal as the two are written (`wayAsWritten`), then how far; how far alone where it
 * stands no way. None for a row with no value or no goal.
 */
function gapOwed(row: BarRow<Value>, read: Read) {
	const value = settled(row.value);
	const goal = goalOf(row);
	if (value === null || goal === null) return;
	const points = read.points ?? read.measure.points;
	const way = wayAsWritten(goal, value, read.measure, points);
	const size = sizeOwed(value, goal, { ...read, points });
	const words = [way === 0 ? "" : arrowFor(way), size ?? ""].filter((word) => word !== "");
	return { way, text: words.join(" ") };
}

/** The ways a row's value may be written: in full (its host's own words, else its measure's), or short. */
function formsOf(row: BarRow<Value>, value: number, reads: Measure): string[] {
	const own = row.text === undefined || row.text === "" ? undefined : row.text;
	return [own ?? reads.text(value), reads.tick(value)];
}

/**
 * Whether a number beside a bar is written as its row owes: its value in one of its forms; then,
 * where a gap is owed, a space and the gap as the text's last run, in the colour the way and the
 * measure owe (good or bad, grey where the measure says neither way is better or the gap reads
 * as none); and with no gap owed, no run at all.
 */
function writtenRight(
	number: TextNode,
	forms: readonly string[],
	gap: ReturnType<typeof gapOwed>,
	better: Measure["better"],
): boolean {
	if (gap === undefined || gap.text === "")
		return forms.includes(number.text) && number.runs === undefined;
	const last = number.runs?.at(-1);
	return (
		forms.some((form) => number.text === `${form} ${gap.text}`) &&
		number.runs?.map((run) => run.text).join("") === number.text &&
		last?.text === ` ${gap.text}` &&
		last.fill === paintFor(gap.way, better, MUTED)
	);
}

/**
 * Every number of a chart of goals not written as its row owes (`writtenRight`). The gaps are
 * owed when `gapped` says so: every one a row has, or, with no room for them, none.
 */
function gapsOff(scene: Scene, rows: Rows, read: Read & { gapped: boolean }): string[] {
	const numbers = of(scene, "value", "text");
	return rowsDrawn(scene, rows).flatMap((row) => {
		const stop = stopsOf(scene).find((one) => one.key === keyOf(row));
		const number = numbers.find((text) => Math.abs(text.y - Number(stop?.y)) < 1e-6);
		const value = settled(row.value);
		// Whether every bar carries a number is another law's (`numbersUneven`).
		if (number === undefined || value === null) return [];
		const gap = read.gapped ? gapOwed(row, read) : undefined;
		return writtenRight(number, formsOf(row, value, read.measure), gap, read.measure.better)
			? []
			: [`${keyOf(row)}: "${number.text}" for a gap of "${gap?.text ?? ""}"`];
	});
}

/** Whether a scene writes any gap after a value. */
const gapped = (scene: Scene) => of(scene, "value", "text").some((text) => text.runs !== undefined);

/** A few rows with a short name, a small value and a small goal each: every gap has room in a wide picture. */
const fewGoals = fc
	.array(
		fc.record({
			value: fc.integer({ min: 1, max: 999 }),
			against: fc.integer({ min: 1, max: 999 }),
		}),
		{ minLength: 1, maxLength: 5 },
	)
	.map((list) => list.map((row, i) => ({ label: `Row ${String(i)}`, ...row })));

describe("ranked bars with a goal for each row", () => {
	sceneLaws(goals.map((given) => drawnOf(given)));

	it("draws each band as long as its row's goal and each bar as long as its value, from zero on one scale, and no band where down is better", () => {
		fc.assert(
			fc.property(goals, (given) => {
				const own = apart(given);
				const scene = barChart(own.rows, own.options, given.env);
				expect(bandsOff(scene, own.rows, own.options.measure)).toEqual([]);
			}),
		);
	});

	it("writes each gap as its row's value and goal read, in the colour the measure owes it, or writes none", () => {
		fc.assert(
			fc.property(goals, (given) => {
				const own = apart(given);
				const scene = barChart(own.rows, own.options, given.env);
				const read = { ...own.options, gapped: gapped(scene) };
				expect(gapsOff(scene, own.rows, read)).toEqual([]);
			}),
		);
	});

	it("with room, writes the gap of every row that has a goal", () => {
		fc.assert(
			fc.property(
				fewGoals,
				measures,
				somePoints,
				envsWithin([480, 1600], [ROOMY, 900]),
				(rows, reads, points, env) => {
					const read = { measure: reads, points: points ?? reads.points };
					const options = {
						measure: reads,
						goal: true,
						...(points === undefined ? {} : { points }),
					};
					const scene = barChart(rows, options, env);
					expect(of(scene, "bar", "rect")).toHaveLength(rows.length);
					expect(gapsOff(scene, rows, { ...read, gapped: true })).toEqual([]);
				},
			),
		);
	});

	it("paints each bar and its band in its row's own colour, never by how near its goal it is", () => {
		fc.assert(
			fc.property(goals, ({ rows, env, options }) => {
				const own = rekeyed(apartSlots(rows), options);
				expect(offPaint(barChart(own.rows, own.options, env), own.rows, own.options)).toEqual([]);
			}),
		);
	});

	it("writes a number on every bar drawn, or on none", () => {
		fc.assert(
			fc.property(goals, (given) => {
				expect(numbersUneven(draw(given))).toBe(false);
			}),
		);
	});

	it("says how many of the rows with a value and a goal reached it, or are within it where down is better", () => {
		fc.assert(
			fc.property(goals, (given) => {
				const read = given.options;
				const ways = given.rows.flatMap((row) => gapOwed(row, read)?.way ?? []);
				const limit = read.measure.better === "down";
				const met = ways.filter((way) => (limit ? way <= 0 : way >= 0)).length;
				const within = met === 1 ? "is within" : "are within";
				const said = `${String(met)} of ${String(ways.length)} ${limit ? within : "reached"} `;
				expect(draw(given).summary.includes(`. ${said}`)).toBe(ways.length > 0);
			}),
		);
	});
});

/** A displayed sRGB colour's relative luminance, as WCAG 2 works it out. */
function luminance(hex: string): number {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
		const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
		return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast of two colours, from 1 to 21, as WCAG 2 works it out. */
function contrast(a: string, b: string): number {
	const [low = 0, high = 0] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
	return (high + 0.05) / (low + 0.05);
}

/** A colour at some strength over a surface, as it is displayed. */
function over(color: string, surface: string, strength: number): string {
	const channels = [1, 3, 5].map((at) => {
		const ink = Number.parseInt(color.slice(at, at + 2), 16);
		const ground = Number.parseInt(surface.slice(at, at + 2), 16);
		return Math.round(ink * strength + ground * (1 - strength))
			.toString(16)
			.padStart(2, "0");
	});
	return `#${channels.join("")}`;
}

/** The least contrast text of a name's size holds with what it is written on (WCAG 2 AA). */
const READABLE = 4.5;

/** Six pages, the first two in focus when a chart asks: the others are then Other's grey. */
const PAGES = [4812, 3790, 2764, 1802, 1006, 512].map((value, i) => ({
	label: `/page-${String(i)}`,
	value,
}));

/**
 * Every bar of a scene whose name, in the colour it is written in, holds less than `READABLE`
 * against the bar's own fill at its strength over the surface, in a theme: by the bar's key.
 */
function unreadable(scene: Scene, theme: Readonly<Record<string, string>>): string[] {
	const shade = (token: string) => String(theme[token]);
	return of(scene, "bar", "rect").flatMap((bar) => {
		const name = of(scene, "name", "text").find((text) => text.key === bar.key);
		if (name === undefined || typeof bar.fill !== "string") return [`${String(bar.key)}: no name`];
		const ground = over(shade(bar.fill), shade(SURFACE), bar.opacity ?? 1);
		const held = contrast(shade(name.fill), ground);
		return held >= READABLE ? [] : [`${String(bar.key)} in ${bar.fill}: ${held.toFixed(2)}`];
	});
}

/**
 * Every edge of a scene that is not its bar's foot: a bar with no edge of its key, or one whose
 * edge does not run the bar's whole length along its lower side, thinner than the bar, in the
 * bar's colour at full strength on a paler bar.
 */
/** Whether an edge lies along its bar's lower side for the bar's whole length, thinner than the bar. */
const alongFoot = (edge: Box, bar: Box) =>
	edge.x === bar.x &&
	edge.width === bar.width &&
	Math.abs(edge.y + edge.height - (bar.y + bar.height)) < 1e-6 &&
	edge.height < bar.height;

function edgesAstray(scene: Scene): string[] {
	const edges = of(scene, "edge", "rect");
	return of(scene, "bar", "rect").flatMap((bar) => {
		const mine = edges.filter((edge) => edge.key === bar.key);
		const [edge] = mine;
		const sound =
			edge !== undefined &&
			mine.length === 1 &&
			alongFoot(edge, bar) &&
			edge.fill === bar.fill &&
			edge.opacity === undefined &&
			(bar.opacity ?? 1) < 1;
		return sound ? [] : [String(bar.key)];
	});
}

/** Every edge not at its row's value on one scale from the plot's left edge, where the bars start. */
function edgesOff(scene: Scene, rows: Rows, reads: Measure): string[] {
	const data = owed(
		scene,
		rowsDrawn(scene, rows).flatMap((row) => {
			const value = settled(row.value);
			return value === null ? [] : [{ key: keyOf(row), value }];
		}),
	);
	const marks = of(scene, "edge", "rect").map((edge) => ({
		key: edge.key,
		at: edge.x + edge.width - scene.plot.x,
	}));
	const values = rows.flatMap((row) => [row.value, row.against ?? null]);
	return lengthsOff(marks, data, { values, reads });
}

describe("ranked bars with their names inside", () => {
	sceneLaws(insides.map((given) => drawnOf(given)));

	it("writes a name on its pale bar at 4.5 to 1 at least, in both themes, in each of the palette's six places and in Other's grey", () => {
		const themes: Readonly<Record<string, Readonly<Record<string, string>>>> = THEMES;
		const reads = measure("Visits");
		const focus = PAGES.slice(0, 2).map((page) => page.label);
		for (const slot of [0, 1, 2, 3, 4, 5]) {
			const scene = barChart(PAGES, { measure: reads, names: "inside", slot, focus }, ROOM);
			const fills = new Set(of(scene, "bar", "rect").map((bar) => bar.fill));
			expect([...fills]).toEqual([palette(slot), OTHER]);
			for (const theme of Object.values(themes)) expect(unreadable(scene, theme)).toEqual([]);
		}
	});

	it("never writes a name over the column of numbers", () => {
		fc.assert(
			fc.property(insides, (given) => {
				const boxes = textBoxes(draw(given), given.env.measure);
				const column = Math.min(...boxes.filter((t) => t.part === "value").map((t) => t.box.left));
				const reaching = boxes.filter((t) => t.part === "name" && t.box.right > column);
				expect(reaching.map((t) => t.text)).toEqual([]);
			}),
		);
	});

	it("draws a rule along the foot of every bar, ending at its row's value on one scale from the left edge", () => {
		fc.assert(
			fc.property(insides, (given) => {
				const own = apart(given);
				const scene = barChart(own.rows, own.options, given.env);
				expect(edgesAstray(scene)).toEqual([]);
				expect(edgesOff(scene, own.rows, own.options.measure)).toEqual([]);
			}),
		);
	});

	it("with room for a few rows, each with a value, draws every one with its edge and its number", () => {
		fc.assert(
			fc.property(insides, roomyEnvs, (given, env) => {
				const few = given.rows.slice(0, 5).map((row, i) => ({ ...row, value: i + 1 }));
				const scene = barChart(few, given.options, env);
				expect(of(scene, "edge", "rect")).toHaveLength(few.length);
				expect(of(scene, "value", "text")).toHaveLength(few.length);
			}),
		);
	});

	it("with a value below zero, draws its names beside the bars, as if not asked", () => {
		fc.assert(
			fc.property(bars, fc.integer({ min: 1, max: 5000 }), ({ rows, env, options }, below) => {
				const given = [...rows, { label: "Below zero", value: -below }];
				const asked = barChart(given, { ...options, names: "inside" }, env);
				expect(JSON.stringify(asked)).toBe(JSON.stringify(barChart(given, options, env)));
			}),
		);
	});
});

/** A row's difference from a level; none for a row with no value. */
const differenceOf = (row: BarRow<Value>, level: number) => {
	const value = settled(row.value);
	return value === null ? null : value - level;
};

/**
 * Every bar of a chart read around a level not as long as its row's difference from the level,
 * on one scale, read whole from the level's line; and every number under the rows not where that
 * scale puts the difference it names.
 */
function differencesOff(scene: Scene, rows: Rows, read: { measure: Measure; level: number }) {
	const data = owed(
		scene,
		rowsDrawn(scene, rows).flatMap((row) => {
			const value = differenceOf(row, read.level);
			return value === null ? [] : [{ key: keyOf(row), value }];
		}),
	);
	const [line] = of(scene, "zero", "line");
	if (line === undefined) return noZero(data);
	const whole = barsFromZero(of(scene, "bar", "rect"), { zero: line.x1, least: LEAST_BAR });
	const span = reach(
		rows.map((row) => differenceOf(row, read.level)),
		{ reads: read.measure },
	);
	const axis = { ticks: ticksAlong(scene, line.x1), reads: read.measure };
	return [
		...whole.adrift,
		...offScale(whole.marks, data, { zero: 0, least: LEAST_BAR, span, axis }),
	];
}

/** What a chart read around a level is read by: its measure, its points, its level and its own colour. */
type Around = Read & { level: number; own: string };

/** A bar as drawn. */
type Bar = ReturnType<typeof of<"rect">>[number];

/**
 * Whether a bar lies on the side of a line its way owes: right of it for a way up, left of it
 * for a way down (a bar at its least width may reach a pixel across), either for no way.
 */
function onItsSide(bar: Bar, line: number, way: number): boolean {
	if (way > 0) return bar.x >= line - 1e-6;
	return way === 0 || bar.x + bar.width <= line + LEAST_BAR + 1e-6;
}

/**
 * Whether the number beside a bar is signed the way its row owes: "+" up, "−" down, none for no
 * way. A share with no way to write points carries its value, which says no way: its side does.
 */
function signedRight(scene: Scene, bar: Bar, way: number, read: Around): boolean {
	const number = of(scene, "value", "text").find(
		(text) => Math.abs(text.y - (bar.y + bar.height / 2)) < 1e-6,
	);
	const signed = read.measure.share !== true || read.points !== undefined;
	return (
		number === undefined ||
		!signed ||
		signIn(number.text.match(/\(([^()]*)\)$/u)?.[1] ?? "") === way
	);
}

/** How one row drawn around a level is wrong, given the way its value stands to the level as written. */
function sideWrong(
	scene: Scene,
	row: BarRow<Value>,
	way: number,
	read: Around,
): string | undefined {
	const [line] = of(scene, "zero", "line");
	const bar = of(scene, "bar", "rect").find((one) => one.key === keyOf(row));
	if (line === undefined || bar === undefined) return "no bar";
	const fill = way === 0 ? MUTED : paintFor(way, read.measure.better, read.own);
	if (bar.fill !== fill) return `${JSON.stringify(bar.fill)}, not ${fill}`;
	if (!onItsSide(bar, line.x1, way)) return "on the wrong side";
	return signedRight(scene, bar, way, read) ? undefined : `signed for other than ${String(way)}`;
}

/**
 * Every row drawn around a level whose side, sign or colour says another way than its
 * difference from the level as written (`wayFromLevel`): above, a bar right of the line, a "+"
 * and the colour of a rise; below, left, a "−" and the colour of a fall; written as none, no
 * sign and grey. Rows' keys must be their own, and no row may bring a colour.
 */
function sidesOff(scene: Scene, rows: Rows, read: Around): string[] {
	return rowsDrawn(scene, rows).flatMap((row) => {
		const value = settled(row.value);
		if (value === null) return [];
		const way = wayFromLevel(read.level, value, read.measure, read.points);
		const wrong = sideWrong(scene, row, way, read);
		return wrong === undefined ? [] : [`${keyOf(row)}: ${wrong}`];
	});
}

/** A row that brings no colour of its own: it wears its chart's. */
const plainRow = ({ slot: _slot, color: _color, other: _other, ...row }: BarRow<Value>) => row;

/** The least share of the plot's width a level's line keeps on either side of it. */
const LEAST_SIDE = 0.1;

describe("ranked bars around a level", () => {
	// Long signed differences can fit once across a tile, but not at both edges.
	const wideDifferences: Given = {
		env: { ...ROOM, width: 240, height: 240 },
		rows: [
			{ label: "Increase", value: 100010686 },
			{ label: "Decrease", value: -100010686 },
		],
		options: {
			measure: measure("Rate", { percent: true }),
			around: { value: 0, label: "Baseline" },
			points: (n) => `${String(Math.round(n * 100))} pts`,
		},
	};
	const longNumbers: Given = {
		...wideDifferences,
		rows: [
			{ label: "Decrease", value: -999999927407 },
			{ label: "Increase", value: 100 },
		],
		options: {
			...wideDifferences.options,
			points: (n) => `${(n * 100).toFixed(1)} pts`,
		},
	};
	sceneLaws(
		arounds.map((given) => drawnOf(given, true)),
		[drawnOf(wideDifferences, true), drawnOf(longNumbers, true)],
	);

	it("draws each bar from the level's line as long as its row's difference, on one scale, the one its axis numbers", () => {
		fc.assert(
			fc.property(arounds, (given) => {
				const own = apart(given);
				const scene = barChart(own.rows, own.options, given.env);
				const read = { measure: own.options.measure, level: given.around.value };
				expect(differencesOff(scene, own.rows, read)).toEqual([]);
			}),
		);
	});

	it("puts each bar on the side its difference is written on, signs its number and colours it the same way, however small the difference", () => {
		fc.assert(
			fc.property(leveled, (given) => {
				const own = apart({ ...given, rows: given.rows.map((row) => plainRow(row)) });
				const scene = barChart(own.rows, own.options, given.env);
				const read = {
					...own.options,
					level: given.around.value,
					own: palette(own.options.slot ?? 0),
				};
				expect(sidesOff(scene, own.rows, read)).toEqual([]);
			}),
		);
	});

	// A count over the runs, not a law of each: at a hundred runs one fresh seed in about three
	// hundred met no such row (seed 89; found on CI, Node 22 on main, 30 Nov), where a run meets
	// some fourteen. A thousand runs of this cheap generator take a second or two.
	it("meets rows whose values read alike but whose difference from the level is written", () => {
		let met = 0;
		fc.assert(
			fc.property(nearArounds, ({ rows, around, options }) => {
				const { measure: reads, points } = options;
				met += rows.filter((row) => {
					const value = settled(row.value);
					if (value === null) return false;
					const alike = wayAsWritten(around.value, value, reads, points) === 0;
					return alike && wayFromLevel(around.value, value, reads, points) !== 0;
				}).length;
			}),
			{ numRuns: NEAR_RUNS },
		);
		expect(met).toBeGreaterThan(0);
	});

	it("keeps room on both sides of the level's line, wherever the rows lie", () => {
		fc.assert(
			fc.property(arounds, (given) => {
				const scene = draw(given);
				const [line] = of(scene, "zero", "line");
				const sides =
					line === undefined
						? []
						: [line.x1 - scene.plot.x, scene.plot.x + scene.plot.width - line.x1];
				expect(sides.filter((side) => side < LEAST_SIDE * scene.plot.width)).toEqual([]);
			}),
		);
	});

	it("never writes a number across the level's line", () => {
		fc.assert(
			fc.property(arounds, (given) => {
				expect(acrossZero(draw(given), given.env)).toEqual([]);
			}),
		);
	});

	it("writes a number on every bar drawn, or on none", () => {
		fc.assert(
			fc.property(arounds, (given) => {
				expect(numbersUneven(draw(given))).toBe(false);
			}),
		);
	});

	it("says how many of the rows with a value are above the level, by their differences as written", () => {
		fc.assert(
			fc.property(leveled, (given) => {
				const read = given.options;
				const ways = given.rows.flatMap((row) => {
					const value = settled(row.value);
					return value === null
						? []
						: [wayFromLevel(given.around.value, value, read.measure, read.points)];
				});
				const above = ways.filter((way) => way > 0).length;
				const said = `. ${String(above)} of ${String(ways.length)} ${above === 1 ? "is" : "are"} above `;
				expect(draw(given).summary.includes(said)).toBe(ways.length > 0);
			}),
		);
	});
});
