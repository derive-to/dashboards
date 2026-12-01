import { least, most } from "../data/range";
import type { Env, Header } from "../data/types";
import { wordsOf } from "../data/words";
import { contentBox } from "../layout/frame";
import { shapesFor } from "../marks/budget";
import { RAMP } from "../marks/shade";
import { type DateWriter, dateWriter, type Parts, tickText } from "../scale/calendar";
import type { Box, Hover } from "../scene/types";
import { widest } from "../text/measure";
import { LINE, MARK, SPACE, TEXT } from "../theme";
import {
	busiestOf,
	type CalendarData,
	type Day,
	endsOf,
	everyDay,
	spanOf,
	type WeekStart,
} from "./calendar-data";
import { BEST_KEY, endsWritten } from "./grid-layout";

// Where a calendar's squares go. There are two arrangements, and the span of days picks one,
// never the box, so a tile keeps its arrangement as it is resized. Up to about three months, a
// block for each month, seven days across. Longer, a column for each week and seven rows. The box
// sets how many blocks stand in a row, or how many bands the weeks are cut into: the number that
// gives the largest squares, so a tile's room is used across and down. Squares stand on whole
// pixels, all one size, so their hairline edges stay crisp.

/** Up to this many days a calendar is a block a month: three months at their longest. */
const BLOCK_DAYS = 93;
/** A square is never smaller than this a side: under it a day cannot be pointed at, and the chart says so. */
const LEAST = 6;
/** A square this wide or wider has room for its day's number. */
const NUMBERED = 22;
/** A square with its gap is never larger than this: past it a day reads as a tile of its own. */
const MOST = 40;
/** The most bands a calendar of weeks is cut into: a month or so a band for a year. */
const BANDS = 12;
/** The room between two bands. */
const BETWEEN = 10;
/** The room between the words over a panel and its squares. */
const HEAD_GAP = 3;
/** The room a weekday's initial keeps from the next one, and a day's number from its square's edge on both sides. */
const LETTER_GAP = 2;
const NUMBER_INSET = 4;
/** The room the key takes under the header: its line, and the gap under it. */
const KEY_ROOM = LINE.tick + SPACE.under;

/** The room between two squares, by their pitch: a hair between small ones, more as they grow. */
const gapFor = (step: number) => (step >= 20 ? 3 : step >= 12 ? MARK.parting : MARK.hair);

/** How round a square's corners are: the house's corner, less for a square too small to carry it. */
const radiusFor = (side: number) => Math.min(MARK.round, Math.max(1, Math.floor(side / 5)));

/** Where a day goes in a plan: its panel (a month's block, a band of weeks), and its column and row there. */
type Place = { panel: number; column: number; row: number };

/**
 * A way to lay the days out: panels of so many columns, so many of them side by side, and each
 * panel's rows; the room kept left of the columns and, in columns, between two panels; the room
 * over each panel's squares; and where a day goes.
 */
type Plan = {
	across: number;
	columns: number;
	rows: readonly number[];
	gutter: number;
	between: number;
	head: number;
	place: (day: Day) => Place;
};

/** A word of the calendar's own, set on one line: a month's name, a weekday's initial. */
export type Word = { text: string; x: number; y: number; anchor: "start" | "middle" };

/** A day's square. */
export type Square = { day: Day; box: Box };

/**
 * What of its key a calendar has room for: the two ends of the range its shade runs between
 * (none where they are one value or read alike), the measure's name after them, the word for
 * the day it outlines, the word for a dashed edge with no fill, and the word for a shaded day
 * under a dashed edge.
 */
export type KeyFit = {
	ramp: { ends: readonly [number, number]; words: readonly [string, string] } | undefined;
	named: boolean;
	best: string | undefined;
	none: string | undefined;
	part: string | undefined;
	/** The top of its line. */
	y: number;
};

export type CalendarLayout = {
	squares: readonly Square[];
	/** How round a square's corners are. */
	radius: number;
	/** The box the squares fill. */
	plot: Box;
	/** How a day's number is written in its square; none where the squares have no room for one. */
	number: ((day: Day) => string) | undefined;
	/** The months' names and the weekdays' initials. */
	words: readonly Word[];
	key: KeyFit | undefined;
	/** The square of the busiest day, when the key has room to say what its outline means. */
	best: Square | undefined;
	/**
	 * How far the arrow keys move among the days, which are stops in date order: in blocks of
	 * seven days across, up and down a week; in columns of a week, up and down a day and left
	 * and right a week.
	 */
	moves: Pick<Hover, "stride" | "across">;
};

/** How many stops a week is. */
const WEEK = 7;

/** How far the arrow keys move in blocks of seven days across, or else in columns of a week. */
const movesOf = (blocks: boolean): CalendarLayout["moves"] =>
	blocks ? { stride: WEEK } : { stride: 1, across: WEEK };

/** A day's column in a week that starts on a given day. */
const columnOf = (day: Day, weekStart: WeekStart) => (day.parts.weekday - weekStart + 7) % 7;

/** The week of its month a day is in, the week that holds the 1st being the first. */
function weekInMonth(day: Day, weekStart: WeekStart): number {
	const lead = (((columnOf(day, weekStart) - (day.parts.day - 1)) % 7) + 7) % 7;
	return Math.floor((day.parts.day - 1 + lead) / 7);
}

/** A month by a number of its own: its year's months and its own place among them. */
const monthOf = (day: Day) => day.parts.year * 12 + day.parts.month;

/**
 * The plans of a block a month, the most blocks side by side first: seven columns each, a row
 * for each week the month has days of the range in, a column of room between two blocks, and
 * two lines over each (its name, and the weekdays' initials).
 */
function blockPlans(days: readonly Day[], weekStart: WeekStart): Plan[] {
	const months = [...Map.groupBy(days, monthOf).values()];
	const firsts = months.map((month) =>
		month[0] === undefined ? 0 : weekInMonth(month[0], weekStart),
	);
	const rows = months.map((month, i) => {
		const last = month.at(-1);
		return last === undefined ? 0 : weekInMonth(last, weekStart) - (firsts[i] ?? 0) + 1;
	});
	const panels = new Map(
		months.map((month, i) => [month[0] === undefined ? 0 : monthOf(month[0]), i]),
	);
	const place = (day: Day): Place => {
		const panel = panels.get(monthOf(day)) ?? 0;
		return {
			panel,
			column: columnOf(day, weekStart),
			row: weekInMonth(day, weekStart) - (firsts[panel] ?? 0),
		};
	};
	const head = 2 * LINE.tick + HEAD_GAP;
	return months.map((_month, i) => ({
		across: months.length - i,
		columns: 7,
		rows,
		gutter: 0,
		between: 1,
		head,
		place,
	}));
}

/**
 * The plans of a column a week, the fewest bands first: seven rows, as many columns a band as
 * share the weeks out, the weekdays' initials left of them, and the months' names over them.
 */
function weekPlans(days: readonly Day[], weekStart: WeekStart, gutter: number): Plan[] {
	const first = days[0];
	const last = days.at(-1);
	if (first === undefined || last === undefined) return [];
	const origin = first.at - columnOf(first, weekStart);
	const weeks = Math.floor((last.at - origin) / 7) + 1;
	return Array.from({ length: Math.min(weeks, BANDS) }, (_v, i): Plan => {
		const each = Math.ceil(weeks / (i + 1));
		const place = (day: Day): Place => {
			const week = Math.floor((day.at - origin) / 7);
			return { panel: Math.floor(week / each), column: week % each, row: (day.at - origin) % 7 };
		};
		const rows = Array.from({ length: Math.ceil(weeks / each) }, () => 7);
		return {
			across: 1,
			columns: each,
			rows,
			gutter,
			between: 0,
			head: LINE.tick + HEAD_GAP,
			place,
		};
	});
}

/** The rows of each band of a plan: the most of the panels that stand side by side in it. */
const bandRows = (plan: Plan): number[] =>
	Array.from({ length: Math.ceil(plan.rows.length / plan.across) }, (_v, band) =>
		Math.max(0, ...plan.rows.slice(band * plan.across, (band + 1) * plan.across)),
	);

/** The pitch a plan's squares have in some room, in whole pixels: as large as fits across and down. */
function pitchOf(plan: Plan, room: { width: number; height: number }): number {
	const bands = bandRows(plan);
	const columns = plan.across * plan.columns + (plan.across - 1) * plan.between;
	const down = bands.reduce((sum, rows) => sum + rows, 0);
	const height = room.height - bands.length * plan.head - (bands.length - 1) * BETWEEN;
	return Math.floor(
		Math.min(MOST, (room.width - plan.gutter) / Math.max(1, columns), height / Math.max(1, down)),
	);
}

type Fitted = { plan: Plan; step: number };

/**
 * The plan a calendar is drawn by: the one with the largest squares, and of plans whose squares
 * are alike the first, so more blocks stand side by side and a year is cut into fewer bands;
 * none when even the largest are under the least a square may be.
 */
function chosen(
	plans: readonly Plan[],
	room: { width: number; height: number },
): Fitted | undefined {
	const fitted = plans.map((plan): Fitted => ({ plan, step: pitchOf(plan, room) }));
	const [first, ...rest] = fitted;
	if (first === undefined) return undefined;
	const best = rest.reduce((largest, one) => (one.step > largest.step ? one : largest), first);
	return best.step - gapFor(best.step) >= LEAST ? best : undefined;
}

/** Where each panel's squares start, by the panel's place. */
function originsOf(
	plan: Plan,
	step: number,
	top: number,
): (panel: number) => { x: number; y: number } {
	const rows = bandRows(plan);
	const tops: number[] = [];
	for (const band of rows.keys()) {
		// A band starts a gap under the last row of the band over it, its own words first.
		const before = tops[band - 1];
		const above = before === undefined ? top : before + (rows[band - 1] ?? 0) * step + BETWEEN;
		tops.push(above + plan.head);
	}
	return (panel) => ({
		x: plan.gutter + (panel % plan.across) * (plan.columns + plan.between) * step,
		y: tops[Math.floor(panel / plan.across)] ?? top,
	});
}

/** The forms a calendar writes of a date: a weekday's initial, and a day's number. */
const NARROW = { weekday: "narrow" } as const;
const NUMBER = { day: "numeric" } as const;

/** A date that falls on a weekday (0 Sunday): 4 January 1970 was a Sunday. */
const onWeekday = (weekday: number): Parts => ({
	year: 1970,
	month: 1,
	day: 4 + weekday,
	hour: 0,
	weekday,
});

/** The weekdays' initials, from the week's first day on. */
const initialsOf = (weekStart: WeekStart, write: DateWriter) =>
	Array.from({ length: 7 }, (_v, i) => write.text(onWeekday((weekStart + i) % 7), NARROW));

/** Every how-many things are named, so that two names keep `need` pixels between their middles. */
const everyFor = (need: number, step: number) => Math.max(1, Math.ceil(need / step));

/** What words are placed with: the plan as fitted, where its panels start, a square's side, and the reader. */
type Placed = Fitted & {
	origin: (panel: number) => { x: number; y: number };
	side: number;
	env: Env;
	write: DateWriter;
};

/** The weekdays' initials over the first block's columns: every one where they fit side by side, else every few. */
function initialsOver(initials: readonly string[], at: Placed): Word[] {
	const { x, y } = at.origin(0);
	const { env } = at;
	const every = everyFor(widest(initials, TEXT.tick, env.measure) + LETTER_GAP, at.step);
	return initials.flatMap((text, column): Word[] => {
		if (column % every !== 0) return [];
		// An initial wider than its square is kept inside the picture at either edge.
		const half = env.measure(text, TEXT.tick) / 2;
		const middle = x + column * at.step + at.side / 2;
		return [
			{
				text,
				x: Math.max(half, Math.min(env.width - half, middle)),
				y: y - HEAD_GAP - LINE.tick / 2,
				anchor: "middle",
			},
		];
	});
}

/** The weekdays' initials left of the first band's rows: every one where they fit one under another, else every few. */
function initialsBeside(initials: readonly string[], at: Placed): Word[] {
	const { y } = at.origin(0);
	const every = everyFor(TEXT.tick.size + 1, at.step);
	const x = (at.plan.gutter - SPACE.gutter) / 2;
	// A letter taller than its square is kept inside the picture at its foot.
	const lowest = at.env.height - TEXT.tick.size / 2;
	return initials.flatMap((text, row): Word[] =>
		row % every === 0
			? [{ text, x, y: Math.min(lowest, y + row * at.step + at.side / 2), anchor: "middle" }]
			: [],
	);
}

/** A month's name over its block: with its year where that is new and fits, else alone, else not at all. */
function blockNames(days: readonly Day[], at: Placed): Word[] {
	const firsts = [...Map.groupBy(days, monthOf).values()].flatMap((month) => month.slice(0, 1));
	const room = 7 * at.step - gapFor(at.step);
	return firsts.flatMap((first, panel): Word[] => {
		const before = firsts[panel - 1]?.parts;
		const { parts } = first;
		const text = [before, parts]
			.map((since) =>
				tickText("month", { parts, ...(since === undefined ? {} : { before: since }) }, at.write),
			)
			.find((name) => at.env.measure(name, TEXT.tick) <= room);
		const { x, y } = at.origin(panel);
		return text === undefined
			? []
			: [{ text, x, y: y - HEAD_GAP - LINE.tick * 1.5, anchor: "start" }];
	});
}

/**
 * A month to name along the top of a band of weeks: its first day drawn there, the band, where
 * its name starts, and whether the band opens part of the way into it.
 */
type Start = { parts: Parts; panel: number; x: number; y: number; lead: boolean };

/**
 * The months to name over the weeks, in date order: each where its 1st is, and the month a band
 * opens in where its 1st is not in the band.
 */
const startsOf = (days: readonly Day[], at: Placed): Start[] =>
	days.flatMap((day, i): Start[] => {
		const place = at.plan.place(day);
		const before = days[i - 1];
		const opens = before === undefined || at.plan.place(before).panel !== place.panel;
		if (day.parts.day !== 1 && !opens) return [];
		const from = at.origin(place.panel);
		return [
			{
				parts: day.parts,
				panel: place.panel,
				x: from.x + place.column * at.step,
				y: from.y - HEAD_GAP - LINE.tick / 2,
				lead: day.parts.day !== 1,
			},
		];
	});

/** The fewest columns from one month's first to the next's: February's four weeks. */
const MONTH_COLUMNS = 4;

/**
 * The months named by a rhythm: the first month that starts in the calendar and every
 * `every`-th after it, so where not every name fits, those left out are left out evenly ("Jan,
 * Mar, May"). The month a band opens in stands beside the rhythm, and is kept for now.
 */
function inRhythm(starts: readonly Start[], every: number): Start[] {
	const counted = starts.filter((start) => !start.lead);
	const named = new Set(counted.filter((_start, n) => n % every === 0));
	return starts.filter((start) => start.lead || named.has(start));
}

/** A month's name as written: the month it names, its band, and where it ends. */
type Named = Word & { parts: Parts; panel: number; end: number };

/** Whether a name starts clear of the one written before it on its line, a label's gap on. */
const clearOf = (x: number, panel: number, before: Named | undefined) =>
	before?.panel !== panel || x >= before.end + SPACE.ticks;

/** A month's name alone, with no year. */
const monthAlone = (start: Start, write: DateWriter) =>
	tickText("month", { parts: start.parts, before: start.parts }, write);

/**
 * Some months' names as written, left to right: each with its year where the year is new since
 * the name before, else alone; one that starts under the name before it, or runs past the
 * picture's edge both ways it can be written, is left out.
 */
function written(starts: readonly Start[], at: Placed): Named[] {
	const wide = (text: string) => at.env.measure(text, TEXT.tick);
	const names: Named[] = [];
	for (const start of starts) {
		const before = names.at(-1);
		if (!clearOf(start.x, start.panel, before)) continue;
		const since = before === undefined ? {} : { before: before.parts };
		const full = tickText("month", { parts: start.parts, ...since }, at.write);
		const text = [full, monthAlone(start, at.write)].find(
			(name) => start.x + wide(name) <= at.env.width,
		);
		if (text === undefined) continue;
		const { x, y, parts, panel } = start;
		names.push({ text, x, y, anchor: "start", parts, panel, end: x + wide(text) });
	}
	return names;
}

/**
 * The months' names along the top of each band of weeks, each from the column its month starts
 * in: every month where the names fit side by side, else every few, evenly. A name carries its
 * year where the year is new, and the name after it gives way where that leaves it no room: a
 * picture says which year it is of. The month a band opens in is named only where its name ends
 * before the next month's starts.
 */
function weekNames(days: readonly Day[], at: Placed): Word[] {
	const starts = startsOf(days, at);
	const wide = (start: Start) => at.env.measure(monthAlone(start, at.write), TEXT.tick);
	const widestName = Math.max(0, ...starts.map((start) => wide(start)));
	const every = everyFor(widestName + SPACE.ticks, MONTH_COLUMNS * at.step);
	const picked = inRhythm(starts, every);
	const kept = picked.filter((start, i) => {
		const next = picked[i + 1];
		const crowded = next?.panel === start.panel && next.x < start.x + wide(start) + SPACE.ticks;
		return !(start.lead && crowded);
	});
	return written(kept, at).map(({ text, x, y, anchor }) => ({ text, x, y, anchor }));
}

/** How a day's number is written in a square of some side: every number where the widest fits, else none. */
function numberFor(side: number, env: Env, write: DateWriter): CalendarLayout["number"] {
	if (side < NUMBERED) return undefined;
	const texts = Array.from({ length: 31 }, (_v, i) =>
		write.text({ ...onWeekday(0), day: i + 1 }, NUMBER),
	);
	if (widest(texts, TEXT.name, env.measure) > side - NUMBER_INSET) return undefined;
	return (day) => texts[day.parts.day - 1] ?? "";
}

/** The width a key's swatch takes with its word: the room before it, its square, and the word. */
const swatchWidth = (word: string, env: Env) =>
	BEST_KEY.lead + BEST_KEY.size + SPACE.value + env.measure(word, TEXT.tick);

/** A part of the key, and the width it takes. */
type Ask = readonly ["ramp" | "none" | "best" | "part" | "named", number];

/**
 * What a calendar's key would say, in the order a reader needs it: the range its shades run
 * between, the word for a dashed edge when a day has no value, the word for the outlined day
 * when there is one and it is outlined (`best`), the word for a day the data covers only part
 * of (whose dashed edge would otherwise read as a day with no value), then the measure's name,
 * which the title says already.
 */
function keyAsks(
	data: CalendarData,
	env: Env,
	at: { ends: readonly [string, string] | undefined; best: boolean },
): Ask[] {
	const { ends } = at;
	const words = wordsOf(env);
	const wide = (text: string) => env.measure(text, TEXT.tick) + SPACE.value;
	const unvalued = spanOf(data) > data.given.filter((day) => day.value !== null).length;
	const ramp: Ask[] =
		ends === undefined ? [] : [["ramp", wide(ends[0]) + RAMP.width + wide(ends[1])]];
	const none: Ask[] = unvalued ? [["none", swatchWidth(words.calendar.noValue, env)]] : [];
	const best: Ask[] =
		!at.best || busiestOf(data) === undefined
			? []
			: [["best", swatchWidth(words.best("highest"), env)]];
	const part: Ask[] = data.given.some((day) => day.part && day.value !== null)
		? [["part", swatchWidth(words.calendar.part, env)]]
		: [];
	const named: Ask[] = ends === undefined ? [] : [["named", wide(data.series.measure.label)]];
	return [...ramp, ...none, ...best, ...part, ...named];
}

/** The parts that fit a width, each taken in its turn while there is room for it. */
function fitting(asks: readonly Ask[], width: number): Set<Ask[0]> {
	const fits = new Set<Ask[0]>();
	let room = width;
	for (const [part, needs] of asks) {
		if (needs > room) continue;
		room -= needs;
		fits.add(part);
	}
	return fits;
}

/**
 * How much of its key a calendar has room for across the picture. Each part is written whole
 * or not at all, and the measure's name only after the range. None when not one part fits.
 */
function keyFit(
	data: CalendarData,
	env: Env,
	at: { y: number; best: boolean },
): KeyFit | undefined {
	const { y } = at;
	const ends = endsOf(data);
	const words = ends === undefined ? undefined : endsWritten(ends, data.series.measure);
	const fits = fitting(keyAsks(data, env, { ends: words, best: at.best }), env.width);
	if (fits.size === 0) return undefined;
	const said = wordsOf(env);
	const ranged = ends !== undefined && words !== undefined && fits.has("ramp");
	return {
		ramp: ranged ? { ends, words } : undefined,
		named: ranged && fits.has("named"),
		best: fits.has("best") ? said.best("highest") : undefined,
		none: fits.has("none") ? said.calendar.noValue : undefined,
		part: fits.has("part") ? said.calendar.part : undefined,
		y,
	};
}

/** The box some squares fill; a pixel at the top left for none. */
function boundsOf(squares: readonly Square[]): Box {
	if (squares.length === 0) return { x: 0, y: 0, width: 1, height: 1 };
	const left = least(squares.map((square) => square.box.x));
	const top = least(squares.map((square) => square.box.y));
	const right = most(squares.map((square) => square.box.x + square.box.width));
	const bottom = most(squares.map((square) => square.box.y + square.box.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/** What a calendar is laid out by: its header, the week's first day, and whether its busiest day is outlined. */
export type Rule = { header: Header; weekStart: WeekStart; best: boolean };

/**
 * Where a calendar's squares, words and key go; none when it has no room: its squares would be
 * under the least a square may be, or there are more days than the picture's marks allow.
 */
export function layoutOf(data: CalendarData, rule: Rule, env: Env): CalendarLayout | undefined {
	const span = spanOf(data);
	if (span === 0 || span > shapesFor(env.width)) return undefined;
	const box = contentBox(env, rule.header);
	const key = keyFit(data, env, { y: box.y, best: rule.best });
	const top = Math.ceil(box.y + (key === undefined ? 0 : KEY_ROOM));
	const room = { width: env.width, height: box.y + box.height - top };
	const write = dateWriter(env.locale);
	const initials = initialsOf(rule.weekStart, write);
	const blocks = span <= BLOCK_DAYS;
	// The days are listed only where they are few, or once there is room to draw them.
	const gutter = Math.ceil(widest(initials, TEXT.tick, env.measure)) + SPACE.gutter;
	const ends = [data.given[0], data.given.at(-1)].flatMap((day) =>
		day === undefined ? [] : [day],
	);
	const plans = blocks
		? blockPlans(everyDay(data), rule.weekStart)
		: weekPlans(ends, rule.weekStart, gutter);
	const fitted = chosen(plans, room);
	if (fitted === undefined) return undefined;
	const days = everyDay(data);
	const side = fitted.step - gapFor(fitted.step);
	const origin = originsOf(fitted.plan, fitted.step, top);
	const squares = days.map((day): Square => {
		const place = fitted.plan.place(day);
		const from = origin(place.panel);
		const x = from.x + place.column * fitted.step;
		return { day, box: { x, y: from.y + place.row * fitted.step, width: side, height: side } };
	});
	const at: Placed = { ...fitted, origin, side, env, write };
	const busiest = key?.best === undefined ? undefined : busiestOf(data);
	return {
		squares,
		radius: radiusFor(side),
		plot: boundsOf(squares),
		number: numberFor(side, env, write),
		words: blocks
			? [...blockNames(days, at), ...initialsOver(initials, at)]
			: [...weekNames(days, at), ...initialsBeside(initials, at)],
		key,
		best:
			busiest === undefined ? undefined : squares.find((square) => square.day.at === busiest.at),
		moves: movesOf(blocks),
	};
}
