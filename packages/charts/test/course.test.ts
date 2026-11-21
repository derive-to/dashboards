import { describe, expect, it } from "vitest";
import {
	type CourseOptions,
	courseChart,
	measure,
	type Scene,
	SURFACE,
	type TimeTable,
	timeBuckets,
	type Value,
} from "../src/index";
import { env, of, stopsOf } from "./helpers";

// The two shapes of a course on the design's own data, in the box the dashboards give it: thirteen
// weeks of offers shown (a count, so columns) and of the acceptance rate (a share, so a line),
// the last week still running. Then the cases a law over all data cannot say: the words it opens
// with, that a shape can be asked for, and that a shape it does not draw is refused at its path.

const BOX = { ...env, width: 175, height: 45 };
const SHOWN = [372, 341, 389, 366, 395, 361, 377, 405, 399, 408, 352, 405, 380];
const RATE = [0.24, 0.26, 0.23, 0.25, 0.27, 0.24, 0.24, 0.23, 0.25, 0.28, 0.25, 0.26, 0.27];
const offers = measure("Offers shown", { whole: true });
const rate = measure("Acceptance rate", { percent: true });

/** Weeks from August 17, 2026, the last still running, of one measure; `late` starts the data a week before, part way into it. */
function weeks(
	measured: typeof offers,
	values: readonly Value[],
	how: { late?: boolean } = {},
): TimeTable {
	const x = timeBuckets(how.late === true ? "2026-08-10" : "2026-08-17", {
		grain: "week",
		count: values.length,
		running: true,
		late: how.late === true,
	});
	return { x, series: [{ key: measured.label, label: measured.label, measure: measured, values }] };
}

const draw = (table: TimeTable | undefined, options: CourseOptions = {}): Scene =>
	courseChart(table, options, BOX);

/** What a scene is drawn with, by kind and part. */
const drawn = (scene: Scene) => ({
	bars: of(scene, "bar", "rect").length,
	faint: of(scene, "bar", "rect").filter((bar) => bar.opacity !== undefined).length,
	lines: of(scene, "line", "path").length,
	dotted: of(scene, "line", "path").filter((path) => path.dash !== undefined).length,
	hollow: of(scene, "end", "circle").filter((end) => end.fill === SURFACE).length,
	stops: stopsOf(scene).length,
});

describe("a course on the design's data", () => {
	it.each([
		[
			"offers shown as thirteen columns, the week still running lighter",
			weeks(offers, SHOWN),
			{},
			{ bars: 13, faint: 1, lines: 0, dotted: 0, hollow: 0, stops: 13 },
		],
		[
			"the acceptance rate as a line, its step into the running week dotted and its end hollow",
			weeks(rate, RATE),
			{},
			{ bars: 0, faint: 0, lines: 2, dotted: 1, hollow: 1, stops: 13 },
		],
		[
			"a count as a line when a line is asked for",
			weeks(offers, SHOWN),
			{ shape: "line" as const },
			{ bars: 0, faint: 0, lines: 2, dotted: 1, hollow: 1, stops: 13 },
		],
		[
			"thirteen columns, not fourteen, when the data starts part of the way into a week before",
			weeks(offers, [120, ...SHOWN], { late: true }),
			{},
			{ bars: 13, faint: 1, lines: 0, dotted: 0, hollow: 0, stops: 13 },
		],
	])("draws %s", (_name, table, options, marks) => {
		expect(drawn(draw(table, options))).toEqual(marks);
	});

	it.each([
		[
			"offers shown",
			weeks(offers, SHOWN),
			"Course of Offers shown. Offers shown went from 372 to 380 so far, Aug 17 – 23, 2026 to Nov 9 – 15, 2026. Highest: Oct 19 – 25, 2026, 408. Lowest: Aug 24 – 30, 2026, 341.",
		],
		[
			"the acceptance rate, whose lowest two weeks read alike and so name none",
			weeks(rate, RATE),
			"Course of Acceptance rate. Acceptance rate went from 24% to 27% so far, Aug 17 – 23, 2026 to Nov 9 – 15, 2026. Highest: Oct 19 – 25, 2026, 28%.",
		],
		["no table at all", undefined, "Course. No data."],
		[
			"no value in any week",
			weeks(
				offers,
				SHOWN.map(() => null),
			),
			"Course of Offers shown. No value: 1 series.",
		],
	])("says of %s what it shows", (_name, table, summary) => {
		expect(draw(table).summary).toBe(summary);
	});
});

describe("a course's input", () => {
	it("refuses a shape it does not draw, at its path", () => {
		expect(() => draw(weeks(offers, SHOWN), { shape: "area" as never })).toThrow(
			expect.objectContaining({ field: "shape" }),
		);
	});
});
