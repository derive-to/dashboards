import { describe, expect, it } from "vitest";
import { pathBounds } from "../laws/scene";
import {
	type Bucket,
	type CalendarOptions,
	ChartInputError,
	calendarChart,
	fillPaint,
	INK,
	type Measure,
	measure,
	type Scene,
	type TimeTable,
	timeBuckets,
} from "../src/index";
import { MARK, TEXT } from "../src/theme";
import { env, first, of, sized, stopsOf, strengthIn, table, texts } from "./helpers";

// One case for each rule a calendar keeps that a law over all data cannot say: which of its two
// arrangements a span of days takes, where the week starts, whose words name the weekdays and
// the months, how a day of zero, a day with no value and a day still running are told apart,
// what its key and its summary say, and what it refuses.

const signups = measure("Signups", { whole: true });
const rate = measure("Conversion", { percent: true });
const errors = measure("Errors", { whole: true, better: "down" });

/** Days from 1 January 2026 (a Thursday), a value each, in a measure; the last still running when told. */
function valued(
	values: readonly (number | null)[],
	how: { of?: Measure; running?: boolean } = {},
): TimeTable {
	const { of: read = signups, running = false } = how;
	const given = table([values], { grain: "day", running });
	return {
		...given,
		series: given.series.map((s) => ({ ...s, measure: read, label: read.label })),
	};
}

/** So many days from 1 January 2026, the first worth 1, the next 2, and on. */
const days = (count: number) => valued(Array.from({ length: count }, (_v, day) => day + 1));

/** Ten days: a zero on the 2nd, nothing on the 3rd, the most on the 5th. */
const TEN = [4, 0, null, 6, 9, 2, 3, 5, 7, 1];

/** A wide room, where a month's squares are large enough for their numbers. */
const WIDE = sized(900, 400);

const draw = (given: TimeTable, options: CalendarOptions = {}, at = env) =>
	calendarChart(given, options, at);

/** Where a day's square is, by the day's key: the box of its edge, and how the edge is drawn. */
function squareOf(scene: Scene, key: string) {
	const edge = first(of(scene, "grid", "path").filter((path) => path.key === key));
	return { ...first(pathBounds(edge.d)), dash: edge.dash };
}

/** A day's fill, by the day's key; none for a day drawn with no fill. */
const cellOf = (scene: Scene, key: string) =>
	of(scene, "cell", "rect").find((cell) => cell.key === key);

/** How strong a day's square is: none where the day has no square. */
const dayStrength = (scene: Scene, key: string) => strengthIn(cellOf(scene, key) ?? {});

/** Which arrangement a scene from 1 January 2026 is in: a Thursday and its Friday share a row in a block, a column in a week. */
function arrangementOf(scene: Scene): "blocks" | "weeks" | "neither" {
	const thursday = squareOf(scene, "2026-01-01");
	const friday = squareOf(scene, "2026-01-02");
	if (thursday.top === friday.top && thursday.left < friday.left) return "blocks";
	return thursday.left === friday.left && thursday.top < friday.top ? "weeks" : "neither";
}

/** Whether a box lies inside a square, a hair of slack on each side. */
const inside = (
	box: { left: number; right: number; top: number; bottom: number },
	square: typeof box,
) =>
	box.left >= square.left - 1 &&
	box.right <= square.right + 1 &&
	box.top >= square.top - 1 &&
	box.bottom <= square.bottom + 1;

/** The box of the one outline a scene draws. */
const outlineOf = (scene: Scene) => first(pathBounds(first(of(scene, "best", "path")).d));

describe("a calendar's arrangement", () => {
	it.each([
		[28, "blocks"],
		[93, "blocks"],
		[94, "weeks"],
		[365, "weeks"],
	] as const)("of %i days is %s", (count, arrangement) => {
		expect(arrangementOf(draw(days(count), {}, WIDE))).toBe(arrangement);
	});

	it.each([
		[90, "blocks"],
		[200, "weeks"],
	] as const)(
		"of %i days is %s in a wide tile and a small one: it goes by the span, not the box",
		(count, arrangement) => {
			const sizes = [sized(1200, 500), sized(640, 320), sized(420, 300), sized(360, 260)];
			expect(sizes.map((at) => arrangementOf(draw(days(count), {}, at)))).toEqual(
				sizes.map(() => arrangement),
			);
		},
	);

	it("names each month over its block, and the months along the top of a year, the first with its year", () => {
		expect(texts(draw(days(90), {}, WIDE), "column").slice(0, 3)).toEqual([
			"Jan 2026",
			"Feb",
			"Mar",
		]);
		const year = texts(draw(days(365), {}, WIDE), "column");
		expect(year).toContain("Jan 2026");
		expect(year).toContain("Dec");
	});

	it("names every other month where not every name fits, evenly", () => {
		// In two bands of small squares. March gives way to the first name, which carries the year;
		// July is named where it starts and where the second band opens.
		const months = texts(draw(days(365), {}, sized(260, 200)), "column").filter(
			(word) => word.length > 1,
		);
		expect(months).toEqual(["Jan 2026", "May", "Jul", "Jul", "Sep", "Nov"]);
	});
});

describe("the week's first day", () => {
	/** The days of January 2026 from Saturday the 3rd to Sunday the 11th: every weekday is among them. */
	const NINE = Array.from({ length: 9 }, (_v, i) => `2026-01-${String(i + 3).padStart(2, "0")}`);

	/** The key of the day whose square stands furthest left among them. */
	const leftmost = (options: CalendarOptions) => {
		const scene = draw(days(28), options, WIDE);
		return first(NINE.toSorted((a, b) => squareOf(scene, a).left - squareOf(scene, b).left));
	};

	it.each([
		["left out", {}, "2026-01-05", "Monday"],
		["1", { weekStart: 1 }, "2026-01-05", "Monday"],
		["0", { weekStart: 0 }, "2026-01-04", "Sunday"],
		["6", { weekStart: 6 }, "2026-01-03", "Saturday"],
	] as const)("%s puts %s, a %s, in the first column", (_given, options, day, _name) => {
		expect(leftmost(options)).toBe(day);
	});

	it.each([[2], [7], ["1"], [null]])("is refused by name when it is %s", (given) => {
		// SAFETY: what a JavaScript host can pass.
		const wrong = () => draw(days(28), { weekStart: given as unknown as 1 });
		expect(wrong).toThrow(ChartInputError);
		expect(wrong).toThrow(/weekStart/u);
	});
});

describe("a calendar's own words", () => {
	/** The weekday initials and the first month's name, as a locale writes them. */
	const worded = (locale: string, weekStart: 0 | 1 = 1) => {
		const scene = draw(days(28), { weekStart }, { ...WIDE, locale });
		const words = texts(scene, "column");
		return { month: words[0], initials: words.slice(1, 8) };
	};

	it("writes the weekdays' initials in the reader's language, from the week's first day", () => {
		expect(worded("en-US").initials).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
		expect(worded("en-US", 0).initials).toEqual(["S", "M", "T", "W", "T", "F", "S"]);
		expect(worded("fr-FR").initials).toEqual(["L", "M", "M", "J", "V", "S", "D"]);
	});

	it("writes the month's name in the reader's language", () => {
		const january = new Date(Date.UTC(2026, 0, 1));
		const written = (locale: string) =>
			new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
				january,
			);
		expect(worded("en-US").month).toBe("Jan 2026");
		expect(worded("fr-FR").month).toBe(written("fr-FR"));
		expect(worded("fr-FR").month).not.toBe(worded("en-US").month);
	});
});

describe("a day of zero, a day with no value and a day still running", () => {
	const given = valued(TEN);
	const scene = draw(given, {}, WIDE);

	it("draws a day of zero as the palest square, with a whole edge", () => {
		expect(dayStrength(scene, "2026-01-02")).toBe(MARK.palest);
		expect(squareOf(scene, "2026-01-02").dash).toBeUndefined();
	});

	it("draws a day with no value as a dashed edge with no fill, and its key says what that is", () => {
		expect(cellOf(scene, "2026-01-03")).toBeUndefined();
		expect(squareOf(scene, "2026-01-03").dash).toBeDefined();
		expect(texts(scene, "legend")).toContain("No value");
	});

	it("keys no dashed edge when every day has a value", () => {
		expect(texts(draw(days(10), {}, WIDE), "legend")).not.toContain("No value");
	});

	it("gives every day an edge, whatever its value", () => {
		expect(of(scene, "grid", "path").map((edge) => edge.key)).toEqual(
			given.x.buckets.map((bucket) => bucket.label),
		);
	});

	it("draws a day still running in its true shade, with a dashed edge, and never as the busiest", () => {
		const whole = draw(valued([4, 6, 2, 9]), {}, WIDE);
		const running = draw(valued([4, 6, 2, 9], { running: true }), {}, WIDE);
		// The same shade as when the day was whole, and the highest among the whole days outlined.
		expect(dayStrength(running, "2026-01-04")).toBe(dayStrength(whole, "2026-01-04"));
		expect(squareOf(running, "2026-01-04").dash).toBeDefined();
		expect(squareOf(running, "2026-01-02").dash).toBeUndefined();
		expect(inside(outlineOf(running), squareOf(running, "2026-01-02"))).toBe(true);
		expect(inside(outlineOf(whole), squareOf(whole, "2026-01-04"))).toBe(true);
		expect(running.summary).toContain("Busiest: Fri, Jan 2, 2026, 6.");
		expect(stopsOf(running).at(-1)?.note).toBe("so far");
	});

	it("dashes a day still running another way than a day with no value", () => {
		const running = draw(valued([4, null, 2, 9], { running: true }), {}, WIDE);
		const edges = of(running, "grid", "path");
		const [none, open] = [first(edges.slice(1, 2)), first(edges.slice(3, 4))];
		expect(none.dash).toBeDefined();
		expect(open.dash).toBeDefined();
		expect(none.stroke).not.toBe(open.stroke);
	});

	it("keys a day still running, shaded under dashes in ink, so its dashes are not read as no value", () => {
		const running = draw(valued([4, null, 2, 9], { running: true }), {}, WIDE);
		expect(texts(running, "legend")).toContain("Partial day");
		const inked = of(running, "legend", "path").filter((path) => path.stroke === INK);
		expect(inked.map((path) => path.dash)).toContain(MARK.moment);
		expect(of(running, "legend", "rect").length).toBeGreaterThan(0);
		expect(texts(draw(valued([4, null, 2, 9]), {}, WIDE), "legend")).not.toContain("Partial day");
	});
});

describe("how a calendar is shaded", () => {
	it("counts from zero for a measure that adds up: the least day is not the palest there could be", () => {
		const scene = draw(valued([50, 75, 100]), {}, WIDE);
		expect(dayStrength(scene, "2026-01-01")).toBeGreaterThan(MARK.palest);
		expect(texts(scene, "legend").slice(0, 2)).toEqual(["0", "100"]);
	});

	it("runs from the least day to the most for a measure that does not add up", () => {
		const scene = draw(valued([0.5, 0.75, 1], { of: rate }), {}, WIDE);
		expect(dayStrength(scene, "2026-01-01")).toBe(MARK.palest);
		expect(texts(scene, "legend").slice(0, 2)).toEqual(["50%", "100%"]);
	});

	it.each([[0], [3], [5]])("is one hue, the palette's at its slot (%i)", (slot) => {
		const scene = draw(days(10), { slot }, WIDE);
		expect(new Set(of(scene, "cell", "rect").map((cell) => fillPaint(cell.fill)))).toEqual(
			new Set([`--dd-series-${String(slot + 1)}`]),
		);
	});

	it.each([[6], [-1], [1.5]])("refuses a slot that is no place in the palette (%s)", (slot) => {
		const wrong = () => draw(days(10), { slot });
		expect(wrong).toThrow(ChartInputError);
		expect(wrong).toThrow(/slot/u);
	});
});

describe("a calendar's key and its busiest day", () => {
	it("stands under the header and over the squares", () => {
		const scene = draw(days(60), { title: "Signups by day" }, WIDE);
		const key = of(scene, "legend", "text");
		const header = of(scene, "header", "text");
		expect(key.length).toBeGreaterThan(0);
		expect(Math.min(...key.map((word) => word.y))).toBeGreaterThan(first(header).y);
		expect(Math.max(...key.map((word) => word.y))).toBeLessThan(scene.plot.y);
	});

	it("outlines the day with the highest value in ink, and says so", () => {
		const scene = draw(valued(TEN));
		expect(first(of(scene, "best", "path")).stroke).toBe(INK);
		expect(inside(outlineOf(scene), squareOf(scene, "2026-01-05"))).toBe(true);
		expect(texts(scene, "legend")).toContain("Highest");
	});

	it("outlines the highest day even where lower is better: the question is which days were busy", () => {
		const scene = draw(valued([4, 9, 1, 3, 2], { of: errors }));
		expect(inside(outlineOf(scene), squareOf(scene, "2026-01-02"))).toBe(true);
		expect(texts(scene, "legend")).toContain("Highest");
		expect(texts(scene, "legend")).not.toContain("Lowest");
		expect(scene.summary).toContain("Busiest: Fri, Jan 2, 2026, 9.");
	});

	it("outlines no day and keys none where asked (`best: false`): a picture that marks a day of its own", () => {
		const scene = draw(valued(TEN), { best: false });
		expect(of(scene, "best", "path")).toEqual([]);
		expect(texts(scene, "legend")).not.toContain("Highest");
		expect(scene.summary).toContain("Busiest");
	});

	it("outlines no day where two share the highest value", () => {
		const scene = draw(valued([4, 9, 9, 3, 2]));
		expect(of(scene, "best", "path")).toEqual([]);
		expect(texts(scene, "legend")).not.toContain("Highest");
		expect(scene.summary).not.toContain("Busiest");
	});

	it("gives up the measure's name before any other word as the picture narrows, and outlines no day it cannot key", () => {
		const said = [640, 320, 200, 120].map((width) => {
			const scene = draw(valued(TEN), {}, sized(width, 300));
			return { words: texts(scene, "legend"), outlined: of(scene, "best", "path").length };
		});
		expect(said.map((at) => at.words)).toEqual([
			["0", "9", "Signups", "Highest", "No value"],
			["0", "9", "Highest", "No value"],
			["0", "9", "Highest"],
			["No value"],
		]);
		expect(said.map((at) => at.outlined)).toEqual([1, 1, 1, 0]);
	});
});

describe("a day's number", () => {
	const numbered = (scene: Scene) => texts(scene, "name");

	it("is written inside every square where the squares are 22 pixels or more, in a name's style", () => {
		const scene = draw(days(31), {}, WIDE);
		expect(numbered(scene)).toEqual(Array.from({ length: 31 }, (_v, day) => String(day + 1)));
		expect(first(stopsOf(scene)).band?.width).toBeGreaterThanOrEqual(22);
		expect(of(scene, "name", "text").map((name) => [name.size, name.fill])).toEqual(
			numbered(scene).map(() => [TEXT.name.size, TEXT.name.fill]),
		);
	});

	it("is written in no square where they are smaller", () => {
		expect(numbered(draw(days(365), {}, WIDE))).toEqual([]);
		expect(numbered(draw(days(90), {}, sized(320, 240)))).toEqual([]);
	});

	it("is written in a day with no value too: in every square or in none", () => {
		expect(numbered(draw(valued(TEN), {}, WIDE))).toHaveLength(10);
	});
});

describe("a calendar with no room", () => {
	it("under six-pixel squares is its header and one line saying why, and still says what it shows", () => {
		const scene = draw(days(365), { title: "Signups" }, sized(200, 120));
		expect(of(scene, "grid", "path")).toEqual([]);
		expect(stopsOf(scene)).toEqual([]);
		expect(texts(scene, "more")).toEqual(["Too small to draw"]);
		expect(scene.summary).toContain("Calendar of Signups by day");
	});

	it("never draws a square under six pixels", () => {
		const sides = [sized(700, 300), sized(420, 300), sized(320, 240), sized(260, 200)].flatMap(
			(at) => stopsOf(draw(days(365), {}, at)).map((stop) => Number(stop.band?.width)),
		);
		expect(sides.length).toBeGreaterThan(0);
		expect(Math.min(...sides)).toBeGreaterThanOrEqual(6);
	});

	it("cuts a year into bands where one strip would leave its squares small, and keeps one strip where it is easy to read", () => {
		const tops = (at: typeof env) =>
			new Set(stopsOf(draw(days(365), {}, at)).map((stop) => stop.band?.y)).size;
		// Seven rows a band.
		expect(tops(sized(1100, 300))).toBe(7);
		expect(tops(sized(420, 300))).toBe(14);
	});

	it.each([["no days", days(0), "No rows"]])("with %s says why", (_case, given, why) => {
		expect(texts(draw(given), "more")).toEqual([why]);
	});
});

describe("what a calendar refuses", () => {
	const two = table(
		[
			[1, 2, 3],
			[4, 5, 6],
		],
		{ grain: "day" },
	);
	const monthly = table([[1, 2, 3]]);
	const daily = days(3);
	/** One of the three days' buckets, by its place. */
	const bucketAt = (place: number) => first(daily.x.buckets.slice(place, place + 1));
	/** The three days with one bucket changed, by its place. */
	const changed = (place: number, change: Partial<Bucket>): TimeTable => ({
		...daily,
		x: {
			...daily.x,
			buckets: daily.x.buckets.map((bucket) =>
				bucket === bucketAt(place) ? { ...bucket, ...change } : bucket,
			),
		},
	});

	it.each([
		["more than one series", two, "series[1]"],
		["no series", { ...daily, series: [] }, "series"],
		["a grain that is not a day", monthly, "x.grain"],
		["a bucket two days long", changed(2, { to: bucketAt(2).to + 86_400_000 }), "x.buckets[2]"],
		["a bucket an hour long", changed(1, { to: bucketAt(1).from + 3_600_000 }), "x.buckets[1]"],
		["two buckets on one day", changed(1, { label: bucketAt(0).label }), "x.buckets[1]"],
	])("refuses %s, at its path", (_case, given, path) => {
		const wrong = () => draw(given);
		expect(wrong).toThrow(ChartInputError);
		expect(wrong).toThrow(expect.objectContaining({ field: path }));
	});

	it("refuses an option it does not take, with the one it most likely meant", () => {
		// SAFETY: what a JavaScript host can pass.
		const wrong = () => draw(daily, { weekstart: 0 } as unknown as CalendarOptions);
		expect(wrong).toThrow(ChartInputError);
		expect(wrong).toThrow(/weekStart/u);
	});
});

describe("the weekday of a bucket", () => {
	/** Seven days from Monday 2 March 2026 in a zone, named by words a calendar cannot read a date from. */
	const zoned = (zone: string): TimeTable => {
		const x = timeBuckets("2026-03-02", { grain: "day", count: 7, timezone: zone });
		return {
			x: { ...x, zone, buckets: x.buckets.map((b, i) => ({ ...b, label: `day ${String(i)}` })) },
			series: [{ key: "s", label: "Signups", values: [1, 2, 3, 4, 5, 6, 7], measure: signups }],
		};
	};

	it.each([["UTC"], ["Pacific/Auckland"], ["America/Los_Angeles"], ["Asia/Kolkata"]])(
		"is read in the table's own zone (%s): its first instant there is a Monday",
		(zone) => {
			const scene = draw(zoned(zone), {}, WIDE);
			// One week from a Monday, the week starting on Monday: seven squares in one row, in order.
			const squares = Array.from({ length: 7 }, (_v, i) => squareOf(scene, `day ${String(i)}`));
			expect(new Set(squares.map((square) => square.top)).size).toBe(1);
			expect(squares.map((square) => square.left)).toEqual(
				squares.map((square) => square.left).toSorted((a, b) => a - b),
			);
			expect(first(stopsOf(scene)).title).toBe("Mon, Mar 2, 2026");
		},
	);

	it("is read from the bucket's name where that is a date, whatever its instants", () => {
		const given = days(7);
		const shifted: TimeTable = {
			...given,
			x: {
				...given.x,
				buckets: given.x.buckets.map((b) => ({
					...b,
					from: b.from - 3_600_000 * 11,
					to: b.to - 3_600_000 * 11,
				})),
			},
		};
		expect(stopsOf(draw(shifted)).map((stop) => stop.title)).toEqual(
			stopsOf(draw(given)).map((stop) => stop.title),
		);
	});

	it("holds a day the clocks change in: 23 hours long, and still a day", () => {
		// The clocks go forward in Berlin on 29 March 2026.
		const x = timeBuckets("2026-03-28", { grain: "day", count: 3, timezone: "Europe/Berlin" });
		const scene = draw({
			x,
			series: [{ key: "s", label: "Signups", values: [1, 2, 3], measure: signups }],
		});
		expect(stopsOf(scene).map((stop) => stop.title)).toEqual([
			"Sat, Mar 28, 2026",
			"Sun, Mar 29, 2026",
			"Mon, Mar 30, 2026",
		]);
	});
});

describe("what a calendar says", () => {
	it("says its measure, its days, their total, the busiest day and the days with no value", () => {
		expect(draw(valued(TEN)).summary).toBe(
			"Calendar of Signups by day, Thu, Jan 1, 2026 to Sat, Jan 10, 2026. 37 in all. Busiest: Mon, Jan 5, 2026, 9. No value: 1 day.",
		);
	});

	it("says a total is so far where its last day is still running", () => {
		expect(draw(valued([4, 6, 2, 9], { running: true })).summary).toBe(
			"Calendar of Signups by day, Thu, Jan 1, 2026 to Sun, Jan 4, 2026. 21 in all so far. Busiest: Fri, Jan 2, 2026, 6.",
		);
	});

	it("keeps every day of an all-missing range reachable", () => {
		const scene = draw(valued([null, null, null]));
		expect(stopsOf(scene).map((stop) => stop.items.length)).toEqual([0, 0, 0]);
		expect(scene.summary).toContain("No value: 3 days");
	});

	it("adds exact currency readings before formatting the calendar total", () => {
		const data = days(2);
		const series = data.series.map((s) => ({
			...s,
			measure: measure("Revenue", { currency: "USD" }),
			values: ["9007199254740993.25", "10.50"],
		}));
		expect(calendarChart({ ...data, series }, {}, WIDE).summary).toContain(
			"$9,007,199,254,741,003.75 in all",
		);
	});

	it("says one day as one day", () => {
		expect(draw(valued([7])).summary).toBe(
			"Calendar of Signups by day, Thu, Jan 1, 2026. 7 in all.",
		);
	});

	it("says no total of a measure that does not add up, and nothing of weekdays", () => {
		const { summary } = draw(valued([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.1, 0.2], { of: rate }));
		expect(summary).not.toContain("in all");
		expect(summary).not.toMatch(/weekday|Mondays|Tuesdays|Saturdays|Sundays|weekend/iu);
	});

	it("counts a day of the range the table has no bucket for as a day with no value, with a square and a stop", () => {
		const gapped = table([[1, 2, 3, 4, 5, 6]], { grain: "day", skip: [2, 3] });
		const scene = draw(gapped);
		expect(scene.summary).toContain("No value: 2 days.");
		expect(stopsOf(scene).map((stop) => stop.key)).toEqual([
			"2026-01-01",
			"2026-01-02",
			"2026-01-03",
			"2026-01-04",
			"2026-01-05",
			"2026-01-06",
		]);
		expect(stopsOf(scene).map((stop) => stop.items.length)).toEqual([1, 1, 0, 0, 1, 1]);
		expect(squareOf(scene, "2026-01-03").dash).toBeDefined();
		expect(stopsOf(scene).map((stop) => stop.title)[2]).toBe("Sat, Jan 3, 2026");
	});
});

describe("what a pointer and a keyboard find on a calendar", () => {
	it.each([
		[60, "a week down, a day across", { stride: 7 }],
		[200, "a day down, a week across", { stride: 1, across: 7 }],
	])("is a stop for each of %i days in date order, the keys moving %s", (count, _moves, owed) => {
		const given = days(count);
		const scene = draw(given, {}, WIDE);
		expect(stopsOf(scene).map((stop) => stop.key)).toEqual(
			given.x.buckets.map((bucket) => bucket.label),
		);
		expect({ stride: scene.hover?.stride, across: scene.hover?.across }).toEqual({
			across: undefined,
			...owed,
		});
		expect(scene.hover?.snap).toBe("nearest");
	});

	it("says each day's whole name and its value, in the chart's colour", () => {
		const stop = first(stopsOf(draw(days(10), { slot: 2 })));
		expect(stop.title).toBe("Thu, Jan 1, 2026");
		expect(stop.items).toEqual([
			expect.objectContaining({ label: "Signups", value: "1", color: "--dd-series-3" }),
		]);
	});
});
