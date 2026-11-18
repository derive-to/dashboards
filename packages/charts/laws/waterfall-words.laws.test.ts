import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Measure, type Points, type WaterfallStep, waterfallChart } from "../src/index";
import { measures, pointsWriters, settled, values } from "./arbitraries";
import { env } from "./every-kind-cases";
import { wayAsWritten, worthFor, worthsIn } from "./scene-reads";
import { walk, wayOwed } from "./waterfall-rows";

/**
 * What a waterfall says of its changes, worked out from the steps given: its largest rise and
 * its largest fall are the steps the data owes (of two changes or more, the one that went that
 * way furthest as written, and none among equals); and its net change, its largest rise and its
 * largest fall are each said to be better or worse exactly as the way they went and the
 * measure's better way owe, and but for those words its summary is the one a measure with no
 * better way gets.
 */

/** Steps named by their place ("S3"): a name that holds no sentence of its own. */
const steps: fc.Arbitrary<WaterfallStep[]> = fc
	.array(fc.record({ value: values, kind: fc.constantFrom("total" as const, "change" as const) }), {
		minLength: 1,
		maxLength: 8,
	})
	.map((list) => list.map((step, i) => ({ label: `S${String(i)}`, ...step })));

const waterfalls = fc.record({
	steps,
	measure: measures,
	points: fc.option(pointsWriters, { nil: undefined }),
});

/** What a change is read by. */
type Read = { measure: Measure; points: Points | undefined };

/**
 * The way the net change went, from the steps alone: from the opening total (zero when the
 * first step is a change) to the last running total, by the library's rule (`wayAsWritten`), a
 * share's off its two ends and any other measure's off the change between them.
 */
function netWay(given: readonly WaterfallStep[], { measure, points }: Read): number {
	const [first] = given;
	const start = first?.kind === "total" ? (settled(first.value) ?? 0) : 0;
	const end = walk(given).after.at(-1) ?? 0;
	return measure.share === true
		? wayAsWritten(start, end, measure, points)
		: wayAsWritten(0, end - start, measure);
}

/**
 * The step a waterfall owes as its largest change one way, from the steps alone: of two changes
 * or more with a value, the one that went that way (`wayOwed`) by the most; none when the two
 * furthest that way read alike, or none went that way.
 */
function largestOwed(given: readonly WaterfallStep[], read: Read, way: 1 | -1) {
	const changes = given.flatMap((step, i) => {
		const value = settled(step.value);
		return step.kind === "total" || value === null ? [] : [{ step, i, value }];
	});
	const [first, second] = changes
		.filter(({ i }) => wayOwed(given, i, read) === way)
		.toSorted((a, b) => way * (b.value - a.value));
	const { text } = read.measure;
	const tied = second !== undefined && text(second.value) === text(first?.value ?? Number.NaN);
	return changes.length < 2 || tied ? undefined : first?.step;
}

/** How a summary names its largest change one way other than it owes: the step owed, once; or none. */
function largestOff(summary: string, word: string, owed: WaterfallStep | undefined): string[] {
	const count = summary.split(`${word}: `).length - 1;
	if (owed === undefined) return count === 0 ? [] : [`${word} said, none owed: ${summary}`];
	return count === 1 && summary.includes(`${word}: ${owed.label}, `)
		? []
		: [`${word} owed ${owed.label}: ${summary}`];
}

/** The worth each sentence of a summary owes, in the order a waterfall says them. */
const worthsOwed = (plain: string, given: readonly WaterfallStep[], read: Read) =>
	[
		...(plain.includes("Net change: ") ? [worthFor(netWay(given, read), read.measure.better)] : []),
		...(plain.includes("Largest rise: ") ? [worthFor(1, read.measure.better)] : []),
		...(plain.includes("Largest fall: ") ? [worthFor(-1, read.measure.better)] : []),
	].filter((worth) => worth !== "");

describe("a waterfall's words", () => {
	it("name as the largest rise and the largest fall the steps its data owes, of two changes or more, and none among equals", () => {
		fc.assert(
			fc.property(waterfalls, ({ steps: given, measure, points }) => {
				const options = points === undefined ? {} : { points };
				const { summary } = waterfallChart(given, { measure, ...options }, env);
				const read = { measure, points };
				expect([
					...largestOff(summary, "Largest rise", largestOwed(given, read, 1)),
					...largestOff(summary, "Largest fall", largestOwed(given, read, -1)),
				]).toEqual([]);
			}),
		);
	});

	it("say each change they name went the better way or the worse as its way and the measure owe, and nothing else of it", () => {
		fc.assert(
			fc.property(waterfalls, ({ steps: given, measure, points }) => {
				const { better: _better, ...neither } = measure;
				const options = points === undefined ? {} : { points };
				const said = waterfallChart(given, { measure, ...options }, env).summary;
				const plain = waterfallChart(given, { measure: neither, ...options }, env).summary;
				expect(said.replaceAll(/, which is (?:better|worse)(?=\.)/gu, "")).toBe(plain);
				expect(worthsIn(said)).toEqual(worthsOwed(plain, given, { measure, points }));
			}),
		);
	});
});
