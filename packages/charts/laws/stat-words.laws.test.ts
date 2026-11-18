import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { INK, MUTED, measure, type Scene, statChart, type TimeTable } from "../src/index";
import { measures, settled, tables, values } from "./arbitraries";
import { env } from "./every-kind-cases";
import { noValueSaid, of } from "./scene";
import { unvaluedIn } from "./time";

/**
 * What a stat says of its change and its course, worked out from the data given: a share's
 * change whose points read as the points of none is no change (a level arrow, in grey, and "No
 * change" in its summary, never "Up 0 pts … which is better"); and its summary counts every value
 * its course is missing, says so when its course has no value at all, and names the course's
 * period from its first value to its last.
 */

/** A host's writer of whole points, with no sign: 0.4 points is written "0 pts". */
const points = (size: number) => `${String(Math.round(size * 100))} pts`;

/** Two shares less than half a point apart: written in whole points, a change of none. */
const nearShares = fc
	.record({
		against: fc.double({ min: 0, max: 1, noNaN: true }),
		by: fc.double({ min: -0.00499, max: 0.00499, noNaN: true }),
		better: fc.option(fc.constantFrom("up" as const, "down" as const), { nil: undefined }),
	})
	.map(({ against, by, better }) => ({
		against,
		value: against + by,
		share: measure("Churn", { percent: true, ...(better === undefined ? {} : { better }) }),
	}));

/** The change's head as drawn, and the colour it is drawn in. */
const headOf = (scene: Scene) =>
	of(scene, "change", "text").map((node) => [node.runs?.[0]?.text, node.runs?.[0]?.fill]);

/** The grey of no change: the quiet grey where a way is better, the ink where neither is. */
const levelPaint = (better: string | undefined) => (better === undefined ? INK : MUTED);

/** A table whose every bucket the host names "⟨i⟩" by its place, so a law knows each name. */
const named = (table: TimeTable): TimeTable => ({
	...table,
	x: { ...table.x, titles: table.x.buckets.map((_b, i) => `⟨${String(i)}⟩`) },
});

/** The places of a course: each bucket the data covers all of, with its first series' value there. */
const courseOf = (table: TimeTable) =>
	table.x.buckets.flatMap((bucket, i) =>
		bucket.partial === undefined ? [{ i, value: settled(table.series[0]?.values[i] ?? null) }] : [],
	);

/**
 * How a stat's summary misnames its course's period: from the name of its first whole bucket
 * with a value to its last's, or "in" its one such bucket's name, or no name at all.
 */
function periodOff(summary: string, table: TimeTable): string[] {
	const valued = courseOf(table).filter((place) => place.value !== null);
	const [first, last] = [valued[0]?.i, valued.at(-1)?.i];
	if (first === undefined || last === undefined)
		return summary.includes("⟨") ? ["a name for a course with no value"] : [];
	const owed =
		first === last ? ` in ⟨${String(first)}⟩.` : `, ⟨${String(first)}⟩ to ⟨${String(last)}⟩.`;
	return summary.includes(owed) ? [] : [`not "${owed}"`];
}

const courses = fc.record({
	table: tables.map((table) => named(table)),
	measure: measures,
	value: values,
});

describe("a stat's words", () => {
	it("calls a share's change whose points read as none no change: a level arrow, in grey, said as no change", () => {
		fc.assert(
			fc.property(nearShares, ({ against, value, share }) => {
				const options = { title: "Churn", measure: share, value, against, points };
				const scene = statChart(undefined, { ...options, againstLabel: "last month" }, env);
				expect(headOf(scene)).toEqual([["→", levelPaint(share.better)]]);
				expect(scene.summary).toContain("No change vs last month.");
				expect(scene.summary).not.toMatch(/\b(?:Up|Down|better|worse)\b/u);
			}),
		);
	});

	it("counts every value its course is missing, before, between and after the ones it has", () => {
		fc.assert(
			fc.property(courses, ({ table, measure: reads, value }) => {
				const scene = statChart(table, { title: "T", measure: reads, value }, env);
				const course = courseOf(table).map((place) => place.value);
				expect(noValueSaid(scene.summary, "value")).toBe(unvaluedIn(course, course.length));
			}),
		);
	});

	it("says its course has no value exactly when it has a course and no whole period of it has one", () => {
		fc.assert(
			fc.property(courses, ({ table, measure: reads, value }) => {
				const scene = statChart(table, { title: "T", measure: reads, value }, env);
				const none = courseOf(table).every((place) => place.value === null);
				expect(noValueSaid(scene.summary, "series", "series")).toBe(Number(none));
			}),
		);
	});

	it("names its course's period from the first bucket with a value to the last", () => {
		fc.assert(
			fc.property(courses, ({ table, measure: reads, value }) => {
				const scene = statChart(table, { title: "T", measure: reads, value }, env);
				expect(periodOff(scene.summary, table)).toEqual([]);
			}),
		);
	});
});
