import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type AllWords, wordsOf } from "../src/data/words";
import { type Env, type TextMeasurer, tableMeasure, type Words } from "../src/index";
import { leftLine } from "../src/marks/more";
import type { HoverColumn } from "../src/scene/types";
import { TEXT } from "../src/theme";
import { names } from "./arbitraries";
import { apart } from "./scene";

/**
 * A chart of rows with no room for them all writes one line naming what it left out: as many
 * names as fit the width, each set apart from the words and the count beside it, the rest
 * counted; when not even one name fits, one count of them all ("14 not drawn"); and the first
 * alone, cut, only where not even that fits. The laws, for any names and any width:
 *
 * - it says the same words as the plain rule, which counts down from every name until the
 *   line fits, never below one, then says the count, then the first alone (`linear`, kept here
 *   as the reference);
 * - it measures the line a few times per doubling of the names, not once per name, and reads
 *   few characters doing so, so a chart of thousands of rows draws in milliseconds;
 * - in a host's own words of the same shape (names parted by more than a digit is wide, then
 *   the count, written the same way whatever its number), it says the same words as counting
 *   down too;
 * - in any host's words, the line it names fits the width, unless it names only the first.
 *   Words that part names by nothing, or whose count changes its form with its number, are
 *   held to this alone: their line can get narrower as it names more.
 */

/**
 * The plain rule: count down from every name until the words fit, never below one; where not
 * even one fits, the count of them all; where not even that fits, the first alone.
 */
function linear(left: readonly HoverColumn[], at: { width: number; env: Env }): string {
	const said = (named: number) =>
		wordsOf(at.env).notShown(
			left.slice(0, named).map((thing) => apart(thing.label)),
			left.length - named,
		);
	const fits = (named: number) => at.env.measure(said(named), TEXT.tick) <= at.width;
	let named = left.length;
	while (named > 1 && !fits(named)) named -= 1;
	if (fits(named)) return said(named);
	const count = `${String(left.length)} not drawn`;
	return at.env.measure(count, TEXT.tick) <= at.width ? count : said(1);
}

const envOf = (width: number, measure: TextMeasurer = tableMeasure, words?: Words): Env => ({
	width,
	height: 300,
	measure,
	locale: "en-US",
	...(words === undefined ? {} : { words }),
});

const columnsOf = (labels: readonly string[]): HoverColumn[] =>
	labels.map((label, index) => ({ key: String(index), label }));

/** The whole words the line says: its text, or what it was cut from. */
function saidBy(left: readonly HoverColumn[], env: Env): string {
	const [node] = leftLine(left, { y: 0, width: env.width, env });
	if (node?.kind !== "text") throw new Error("no line");
	return node.full ?? node.text;
}

/** Labels that are hard to fit: empty, very long, CJK, right to left, and the same one twice. */
const labels: fc.Arbitrary<string> = fc.oneof(
	{ weight: 3, arbitrary: names },
	{ weight: 2, arbitrary: fc.constant("") },
	{ weight: 1, arbitrary: fc.constantFrom("Plan 28", "Plan 28", "東京の店舗", "مبيعات الربع") },
	{ weight: 1, arbitrary: fc.string({ minLength: 60, maxLength: 200 }) },
);

/** No room at all, a little, some, and far more than any line needs. */
const widths: fc.Arbitrary<number> = fc.oneof(
	fc.constant(0),
	fc.double({ min: 0, max: 40, noNaN: true }),
	fc.integer({ min: 40, max: 2000 }),
	fc.constant(1e9),
);

describe("the line naming what a chart left out", () => {
	it("says the same words as counting down from every name", () => {
		fc.assert(
			fc.property(fc.array(labels, { minLength: 1, maxLength: 160 }), widths, (given, width) => {
				const left = columnsOf(given);
				const env = envOf(width);
				expect(saidBy(left, env)).toBe(linear(left, { width, env }));
			}),
			{ numRuns: 500 },
		);
	});

	// An empty name adds only ", " to the line, which is narrower than the digit the count loses
	// as it goes from ten to nine: there the line gets narrower by naming one more. Every width
	// a line can be, at every count of names up to past a hundred, holds it to the same words.
	it.each([
		[
			"one name, then empty ones",
			(count: number) => ["Plan", ...Array.from({ length: count - 1 }, () => "")],
		],
		[
			"empty and named in turn",
			(count: number) => Array.from({ length: count }, (_, i) => (i % 2 === 0 ? "" : "P")),
		],
	])("says the same words at every width a line can be: %s", (_name, make) => {
		for (let count = 2; count <= 120; count += 1) {
			const left = columnsOf(make(count));
			const lines = Array.from({ length: count }, (_, named) =>
				tableMeasure(
					wordsOf({}).notShown(make(count).slice(0, named + 1), count - named - 1),
					TEXT.tick,
				),
			);
			for (const width of lines) {
				const env = envOf(width);
				expect(saidBy(left, env)).toBe(linear(left, { width, env }));
			}
		}
	});

	it("measures a few times per doubling of the names, not once per name", () => {
		let measured = 0;
		const counting: TextMeasurer = (text, font) => {
			measured += 1;
			return tableMeasure(text, font);
		};
		const left = columnsOf(Array.from({ length: 2000 }, (_, index) => `Plan ${String(index + 1)}`));
		leftLine(left, { y: 0, width: 300, env: envOf(300, counting) });
		expect(measured).toBeLessThanOrEqual(64);
	});

	// The search starts from one name and doubles, so it reads the short lines near its answer,
	// not half of every name at each step from the top. One line of every name is still read.
	it("reads few characters past the line of every name, however many rows were left out", () => {
		let read = 0;
		const counting: TextMeasurer = (text, font) => {
			read += text.length;
			return tableMeasure(text, font);
		};
		const given = Array.from({ length: 20_000 }, (_, index) => `Plan ${String(index + 1)}`);
		const whole = wordsOf({}).notShown(
			given.map((name) => apart(name)),
			0,
		).length;
		leftLine(columnsOf(given), { y: 0, width: 480, env: envOf(480, counting) });
		expect(read - whole).toBeLessThanOrEqual(2000);
	});

	// A host's words are held to counting down where their line grows as it names more: names
	// parted by something wider than a digit, the rest counted after them in one form whatever
	// the number. Words that part names by nothing, or count one and many in different words,
	// can get narrower as they name more, and are held only to fitting.
	it("says the same words as counting down in a host's words that part names visibly and count in one form", () => {
		const hosts: AllWords["notShown"][] = [
			(named, more) =>
				`Hidden: ${[...named, ...(more > 0 ? [`+${String(more)}`] : [])].join("; ")}`,
			(named, more) => `${named.join(" · ")}${more > 0 ? ` · und ${String(more)} weitere` : ""}`,
			(named, more) => `非表示: ${named.join("、 ")}${more > 0 ? `、 他${String(more)}件` : ""}`,
		];
		fc.assert(
			fc.property(
				fc.array(labels, { minLength: 1, maxLength: 120 }),
				widths,
				fc.constantFrom(...hosts),
				(given, width, notShown) => {
					const left = columnsOf(given);
					const env = envOf(width, tableMeasure, { ...wordsOf({}), notShown });
					expect(saidBy(left, env)).toBe(linear(left, { width, env }));
				},
			),
			{ numRuns: 300 },
		);
	});

	it("in any host's words, fits the width, counts them all, or names only the first", () => {
		const hosts: AllWords["notShown"][] = [
			(named, more) => `${String(more)} more: ${named.join(" · ")}`,
			(named, more) => (more > 0 ? `${named.join("/")} +${String(more)}` : named.join("/")),
			// One left over is said in other words than many: the line is shorter with one to go.
			(named, more) =>
				`${named.join(", ")}${more === 1 ? ", another" : more > 0 ? `, ${String(more)} more categories not included` : ""}`,
		];
		fc.assert(
			fc.property(
				fc.array(labels, { minLength: 1, maxLength: 80 }),
				widths,
				fc.constantFrom(...hosts),
				(given, width, notShown) => {
					const env = envOf(width, tableMeasure, { ...wordsOf({}), notShown });
					const said = saidBy(columnsOf(given), env);
					const first = notShown(
						given.slice(0, 1).map((name) => apart(name)),
						given.length - 1,
					);
					const count = `${String(given.length)} not drawn`;
					expect(said === first || said === count || tableMeasure(said, TEXT.tick) <= width).toBe(
						true,
					);
				},
			),
		);
	});
});
