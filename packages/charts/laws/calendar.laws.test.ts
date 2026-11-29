import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ChartInputError, calendarChart, type Env, type Scene } from "../src/index";
import { LINE, TEXT } from "../src/theme";
import { envsWithin, roomyEnvs, tables } from "./arbitraries";
import {
	arrangementOwed,
	boxesIn,
	busiestOwed,
	type Case,
	calendars,
	misplaced,
	squaresIn,
	zonedCalendars,
} from "./calendar-cases";
import { noValueSaid, of, pastHeader, pathBounds, stopsOf, texts } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { paintsOff, palette } from "./scene-reads";

/**
 * The laws of a calendar, for any days in any room:
 *
 * - every day of the range has a square and a stop, in date order, valued or not, and a fill
 *   exactly where it has a value; the stop `across` on (one where left out) is the day drawn
 *   beside it, and the stop `stride` on the day drawn under it: in blocks of seven days across
 *   a week down, in columns of a week a day down and a week across;
 * - a day's column and row agree with its date and the week's first day, read in the table's
 *   own zone;
 * - a higher day is never paler, in one hue at the chart's slot;
 * - a day with no value, a day still running and any other day are told apart by their edges;
 * - its arrangement goes by its span of days, whatever its size;
 * - its squares are one size on whole pixels, never under six pixels, numbered in every square
 *   or in none, and only at 22 pixels or more;
 * - the one highest whole day is outlined, where the key says what the outline is;
 * - with data, at every size, it draws its squares or says in one line why not.
 */

/** A picture wide and tall enough that the key holds every word it may. */
const wide = roomyEnvs.map((env) => ({ ...env, width: Math.max(640, env.width) }));

const draw = (given: Case, env: Env = given.env) =>
	calendarChart(given.data(false), given.options, env);

/** Whether a scene draws its squares. */
const drawn = (scene: Scene) => stopsOf(scene).length > 0;

/** The least a square may be, and the least a numbered one may be: the spec's own two numbers. */
const LEAST = 6;
const NUMBERED = 22;

/** The stops a scene's arrow keys move by: left and right `across`, up and down `stride`, one where left out. */
const movesOf = (scene: Scene) => ({
	beside: scene.hover?.across ?? 1,
	under: scene.hover?.stride ?? 1,
});

/** Whether square `b` is drawn right after square `a` along one axis: the next pitch along, on the same line. */
const nextTo = (a: number, b: number, side: number) => b - a > 0 && b - a <= side * 1.5;

/**
 * Each day whose square has another drawn right beside it or right under it where that other is
 * not the stop the keys' moves (`across`, `stride`) reach from it, with the two days' keys and
 * which way; and how many such neighbours there are at all.
 */
function neighboursOff(scene: Scene): { off: string[]; checked: number } {
	const stops = stopsOf(scene);
	const moves = movesOf(scene);
	const off: string[] = [];
	let checked = 0;
	stops.forEach((stop, i) => {
		const a = stop.band;
		if (a === undefined) return;
		stops.forEach((other, j) => {
			const b = other.band;
			if (b === undefined) return;
			const beside = Math.abs(a.y - b.y) < 0.5 && nextTo(a.x, b.x, a.width);
			const under = Math.abs(a.x - b.x) < 0.5 && nextTo(a.y, b.y, a.height);
			if (!beside && !under) return;
			checked += 1;
			const owed = i + (beside ? moves.beside : moves.under);
			if (j !== owed) off.push(`${stop.key} ${beside ? "beside" : "over"} ${other.key}`);
		});
	});
	return { off, checked };
}

/** The moves each arrangement owes: in blocks a week down, in columns of a week a day down and a week across. */
const MOVES_OWED = {
	blocks: { beside: 1, under: 7 },
	weeks: { beside: 7, under: 1 },
} as const;

/** What a chart with no room for its squares writes where they would be. */
const TOO_SMALL = "Too small to draw";

/**
 * What is wrong with a calendar that has data, at its size: nothing when it draws its squares,
 * says in one muted line that it is too small to draw, or is its header alone in a picture with
 * no room past it for that line.
 */
function roomless(scene: Scene, at: Env): string[] {
	const past = pastHeader(scene);
	if (drawn(scene)) return [];
	if (past.length === 1 && texts(scene, "more")[0] === TOO_SMALL) return [];
	const none =
		scene.plot.height < LINE.tick || at.measure(TOO_SMALL, TEXT.tick) > scene.plot.width + 0.01;
	return past.length === 0 && none
		? []
		: [`at ${String(at.width)} by ${String(at.height)}: ${past.join()}`];
}

describe("a calendar chart", () => {
	sceneLaws(
		calendars.map(
			(given): Drawn => ({
				env: given.env,
				draw: () => draw(given),
				settled: () => calendarChart(given.data(true), given.options, given.env),
				some: given.owed.some((day) => day.value !== null),
			}),
		),
	);

	it("has a square and a stop for every day of the range, in date order, valued or not, and a fill exactly where there is a value", () => {
		fc.assert(
			fc.property(calendars, roomyEnvs, (given, env) => {
				const scene = draw(given, env);
				const some = given.owed.some((day) => day.value !== null);
				expect(drawn(scene)).toBe(some);
				const keys = some ? given.owed.map((day) => day.key) : [];
				const valued = some ? given.owed.filter((day) => day.value !== null) : [];
				expect(of(scene, "grid", "path").map((edge) => edge.key)).toEqual(keys);
				expect(stopsOf(scene).map((stop) => stop.key)).toEqual(keys);
				expect(of(scene, "cell", "rect").map((cell) => cell.key)).toEqual(
					valued.map((day) => day.key),
				);
				expect(
					stopsOf(scene)
						.filter((stop) => stop.items.length > 0)
						.map((stop) => stop.key),
				).toEqual(valued.map((day) => day.key));
			}),
		);
	});

	it("finds each day where its square is", () => {
		fc.assert(
			fc.property(calendars, ({ data, options, env }) => {
				const scene = calendarChart(data(false), options, env);
				const squares = squaresIn(scene);
				const off = stopsOf(scene).filter((stop) => {
					const square = squares.get(stop.key);
					const box = stop.band;
					return (
						square === undefined ||
						box === undefined ||
						Math.abs(square.left - box.x) > 1 ||
						Math.abs(square.top - box.y) > 1 ||
						Math.abs(stop.x - (box.x + box.width / 2)) > 1e-9 ||
						Math.abs(stop.y - (box.y + box.height / 2)) > 1e-9
					);
				});
				expect(off).toEqual([]);
			}),
		);
	});

	it("moves its keys to the day drawn beside or under a day: a week down in blocks, a week across in columns", () => {
		fc.assert(
			fc.property(calendars, roomyEnvs, (given, env) => {
				const scene = draw(given, env);
				fc.pre(drawn(scene));
				expect(movesOf(scene)).toEqual(MOVES_OWED[arrangementOwed(given.owed)]);
				expect(neighboursOff(scene).off).toEqual([]);
			}),
		);
	});

	it("checks the keys' moves against real neighbours in both arrangements", () => {
		const counts = { blocks: 0, weeks: 0 };
		fc.assert(
			fc.property(calendars, roomyEnvs, (given, env) => {
				const scene = draw(given, env);
				counts[arrangementOwed(given.owed)] += neighboursOff(scene).checked;
			}),
		);
		expect(counts.blocks).toBeGreaterThan(0);
		expect(counts.weeks).toBeGreaterThan(0);
	});

	it("puts each day in the column and the row of its date, by the week's first day", () => {
		fc.assert(
			fc.property(calendars, roomyEnvs, (given, env) => {
				const scene = draw(given, env);
				fc.pre(drawn(scene));
				expect(misplaced(scene, given.owed, given.weekStart)).toEqual([]);
			}),
		);
	});

	it("reads a day's date in the table's own zone where its name is no date", () => {
		fc.assert(
			fc.property(zonedCalendars, roomyEnvs, ({ table, options, weekStart, owed }, env) => {
				const scene = calendarChart(table, options, env);
				expect(stopsOf(scene).map((stop) => stop.key)).toEqual(owed.map((day) => day.key));
				expect(misplaced(scene, owed, weekStart)).toEqual([]);
			}),
		);
	});

	it("never draws a higher day paler, and days of one value alike", () => {
		fc.assert(
			fc.property(calendars, roomyEnvs, (given, env) => {
				const scene = draw(given, env);
				const depth = new Map(
					of(scene, "cell", "rect").map((cell) => [cell.key, cell.opacity ?? 1]),
				);
				const ranked = given.owed
					.flatMap((day) =>
						day.value === null ? [] : [{ value: day.value, depth: depth.get(day.key) }],
					)
					.toSorted((a, b) => a.value - b.value);
				const paler = ranked.filter((day, i) => {
					const below = ranked[i - 1];
					if (below === undefined) return false;
					const same = below.value === day.value;
					return (day.depth ?? -1) < (below.depth ?? 2) || (same && day.depth !== below.depth);
				});
				expect(paler).toEqual([]);
				// And the highest day is deeper than the lowest, where the two differ: no one shade for all.
				const [lowest, highest] = [ranked[0], ranked.at(-1)];
				const flat =
					lowest !== undefined &&
					highest !== undefined &&
					highest.value > lowest.value &&
					highest.depth === lowest.depth;
				expect(flat).toBe(false);
			}),
		);
	});

	it("shades every square in the chart's own colour, at its slot", () => {
		fc.assert(
			fc.property(calendars, ({ data, options, env }) => {
				const scene = calendarChart(data(false), options, env);
				const cells = { keys: of(scene, "cell", "rect").map((cell) => cell.key ?? "") };
				expect(paintsOff(scene, [cells], palette(options.slot ?? 0))).toEqual([]);
			}),
		);
	});

	it("edges a day with no value in dashes with no fill, a day the data covers part of in other dashes over its fill, and any other day whole", () => {
		fc.assert(
			fc.property(calendars, roomyEnvs, (given, env) => {
				const scene = draw(given, env);
				fc.pre(drawn(scene));
				const edges = new Map(of(scene, "grid", "path").map((edge) => [edge.key, edge]));
				const looks = (key: string) => {
					const edge = edges.get(key);
					return `${edge?.dash === undefined ? "whole" : "dashed"} ${edge?.stroke ?? ""}`;
				};
				const kinds = Map.groupBy(given.owed, (day) =>
					day.value === null ? "none" : day.part ? "part" : "whole",
				);
				const seen = (kind: "none" | "part" | "whole") =>
					new Set((kinds.get(kind) ?? []).map((day) => looks(day.key)));
				// Each kind of day has one look, and no two kinds share one.
				const all = [seen("none"), seen("part"), seen("whole")];
				expect(all.filter((one) => one.size > 1)).toEqual([]);
				expect(new Set(all.flatMap((one) => [...one])).size).toBe(
					all.filter((one) => one.size > 0).length,
				);
				expect(
					[...seen("none"), ...seen("part")].filter((look) => look.startsWith("whole")),
				).toEqual([]);
				expect([...seen("whole")].filter((look) => look.startsWith("dashed"))).toEqual([]);
			}),
		);
	});

	it("takes its arrangement from its span of days, whatever its size", () => {
		fc.assert(
			fc.property(calendars, roomyEnvs, roomyEnvs, (given, one, other) => {
				const pair = given.owed.findIndex((day, i) => {
					const next = given.owed[i + 1];
					return next !== undefined && next.month === day.month && next.weekday !== given.weekStart;
				});
				fc.pre(pair >= 0 && given.owed.some((day) => day.value !== null));
				const [first, second] = [given.owed[pair], given.owed[pair + 1]];
				// Two days of one week of one month share a row in a block, and a column in a week.
				const read = (env: Env) => {
					const squares = squaresIn(draw(given, env));
					const a = squares.get(first?.key ?? "");
					const b = squares.get(second?.key ?? "");
					if (a === undefined || b === undefined) return "none";
					return a.top === b.top ? "blocks" : a.left === b.left ? "weeks" : "neither";
				};
				expect([read(one), read(other)]).toEqual([
					arrangementOwed(given.owed),
					arrangementOwed(given.owed),
				]);
			}),
		);
	});

	it("draws squares of one size on whole pixels, never under six, numbered in every square or none, and only from 22", () => {
		fc.assert(
			fc.property(calendars, ({ data, options, env, owed }) => {
				const scene = calendarChart(data(false), options, env);
				const boxes = boxesIn(scene);
				const sides = new Set(boxes.flatMap((box) => [box.width, box.height]));
				expect(sides.size).toBeLessThanOrEqual(1);
				const [side = Number.POSITIVE_INFINITY] = sides;
				expect(side).toBeGreaterThanOrEqual(LEAST);
				expect(boxes.filter((box) => !Number.isInteger(box.x) || !Number.isInteger(box.y))).toEqual(
					[],
				);
				const numbers = of(scene, "name", "text");
				expect([0, boxes.length]).toContain(numbers.length);
				// In English every day's number fits a square of 22 pixels, so it is there from 22 on.
				expect(numbers.length > 0).toBe(boxes.length > 0 && side >= NUMBERED);
				expect(numbers.map((number) => number.text)).toEqual(
					numbers.map((_n, i) => String(owed[i]?.day ?? "")),
				);
			}),
		);
	});

	it("outlines the one highest whole day, inside its square, exactly where its key says what the outline is", () => {
		fc.assert(
			fc.property(calendars, wide, (given, env) => {
				const scene = draw(given, env);
				fc.pre(drawn(scene));
				const owed = busiestOwed(given.owed, given.measure);
				const keyed = texts(scene, "legend").includes("Highest");
				// With the room a wide picture has, the key says so whenever there is such a day.
				expect(keyed).toBe(owed !== undefined);
				expect(texts(scene, "legend")).not.toContain("Lowest");
				const outlines = of(scene, "best", "path").flatMap((outline) => pathBounds(outline.d));
				expect(outlines).toHaveLength(owed === undefined ? 0 : 1);
				const square = boxesIn(scene)[given.owed.findIndex((day) => day.key === owed?.key)];
				const outside = outlines.filter(
					(box) =>
						square === undefined ||
						box.left < square.x ||
						box.top < square.y ||
						box.right > square.x + square.width ||
						box.bottom > square.y + square.height,
				);
				expect(outside).toEqual([]);
			}),
		);
	});

	it("never outlines a day without saying what the outline is", () => {
		fc.assert(
			fc.property(calendars, ({ data, options, env }) => {
				const scene = calendarChart(data(false), options, env);
				expect(of(scene, "best", "path")).toHaveLength(
					texts(scene, "legend").includes("Highest") ? 1 : 0,
				);
			}),
		);
	});

	it("sets its key under the header and over every square, inside the picture, and keys a dashed edge exactly when a day has no value", () => {
		fc.assert(
			fc.property(calendars, wide, (given, env) => {
				const scene = draw(given, env);
				fc.pre(drawn(scene));
				const key = of(scene, "legend", "text");
				const top = Math.min(...boxesIn(scene).map((box) => box.y));
				expect(
					key.filter((word) => word.y + word.size / 2 > top || word.full !== undefined),
				).toEqual([]);
				expect(texts(scene, "legend").includes("No value")).toBe(
					given.owed.some((day) => day.value === null),
				);
				expect(texts(scene, "legend").includes("Partial day")).toBe(
					given.owed.some((day) => day.part && day.value !== null),
				);
			}),
		);
	});

	it("writes the ends of the range its shade runs between: from zero for a measure that adds up, else from its least day", () => {
		fc.assert(
			fc.property(calendars, wide, (given, env) => {
				const scene = draw(given, env);
				// The ramp's steps are square-cornered; a partial day's key square is round, as a day is.
				const steps = of(scene, "legend", "rect").filter((rect) => rect.radius === undefined);
				fc.pre(steps.length > 0);
				const values = given.owed.flatMap((day) => (day.value === null ? [] : [day.value]));
				const adds = given.measure.additive !== false;
				const low = Math.min(...values, ...(adds ? [0] : []));
				const high = Math.max(...values, ...(adds ? [0] : []));
				const { tick, text } = given.measure;
				const written = texts(scene, "legend").slice(0, 2);
				expect(written[0]).not.toBe(written[1]);
				expect([
					[tick(low), tick(high)],
					[text(low), text(high)],
				]).toContainEqual(written);
				// The ramp only deepens to the right.
				const deepening = steps.every(
					(step, i) => (step.opacity ?? 1) >= (steps[i - 1]?.opacity ?? 0),
				);
				expect(deepening).toBe(true);
			}),
		);
	});

	it("says how many days had no value, and what the days add up to only for a measure that adds up", () => {
		fc.assert(
			fc.property(calendars, ({ data, options, env, owed, measure }) => {
				const { summary } = calendarChart(data(false), options, env);
				expect(noValueSaid(summary, "day")).toBe(owed.filter((day) => day.value === null).length);
				const some = owed.some((day) => day.value !== null);
				expect(summary.includes(" in all")).toBe(some && measure.additive !== false);
				expect(summary).not.toMatch(/weekday|weekend|Mondays|Sundays/iu);
			}),
		);
	});

	it("with data, at every size draws its squares, or says in one muted line it is too small to draw, or has room for nothing past its header", () => {
		fc.assert(
			fc.property(calendars, envsWithin([20, 1400], [20, 900]), (given, env) => {
				fc.pre(given.owed.some((day) => day.value !== null));
				expect(roomless(draw(given, env), env)).toEqual([]);
			}),
		);
	});

	it("refuses a table that is not of days, or not of one series, at its path", () => {
		fc.assert(
			fc.property(tables, roomyEnvs, (table, env) => {
				const several = table.series.length > 1 ? "series[1]" : undefined;
				const wrong = table.x.grain === "day" ? several : "x.grain";
				const tried = () => calendarChart(table, {}, env);
				fc.pre(wrong !== undefined);
				expect(tried).toThrow(ChartInputError);
				expect(tried).toThrow(expect.objectContaining({ field: wrong }));
			}),
		);
	});
});
