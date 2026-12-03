import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	measure,
	partsChart,
	renderSvg,
	type Scene,
	stackChart,
	tableMeasure,
} from "../src/index";
import { roomyEnvs } from "./arbitraries";
import { of } from "./scene";

/**
 * A chart of a whole draws what it folds into Other as one: one segment under one key, named by
 * how many it holds, the first few of them by name in its summary. So its picture does not grow
 * with how many parts fold: a tail of 6,000 parts writes about what a tail of 60 adding up to as
 * much writes, but for the digits of its counts, and what a wider count does to a parts chart's
 * labels. A name for Other too wide to stand over Other's segment is tied to it by a leader,
 * and with it every label on its line; with less room still, labels move to rows under the
 * bar. Either is written once for a segment, never once for a part folded. A host learns what
 * Other holds from `scene.left`, which lists every part folded, never from the size of the
 * picture.
 */

/** The segments a whole past the palette is drawn in, however many parts fold: the palette's six and Other. */
const SEGMENTS = 7;

/**
 * The most a leader is written in: about 150 characters for a straight tick, and about 200 for
 * one that turns across to its segment, under its key and in its colour. A row under the bar
 * writes no more than that over the label it stands in for.
 */
const LEADER = 208;

/**
 * The most the digits of the counts add: two digits and a comma more wherever a count is
 * written, and a digit here and there in the places of what a wider name moves.
 */
const DIGITS = 64;

/**
 * The most the picture may grow by from 60 parts folded to 6,000: the digits of the counts, and
 * in a parts chart a leader for each segment. A key or a name for each part folded would be
 * tens of kilobytes.
 */
const MOST_GROWN = SEGMENTS * LEADER + DIGITS;

/** Parts with room of their own: the palette's six, as a whole past the palette has. */
const heads = fc.array(fc.integer({ min: 1_000, max: 90_000 }), { minLength: 6, maxLength: 6 });

/** A tail of `count` parts past the palette, each smaller than any head, adding up to 600 whatever the count. */
const tail = (count: number) =>
	Array.from({ length: count }, (_v, i) => ({
		key: `t${String(i)}`,
		label: `Tail ${String(i)}`,
		value: 600 / count,
	}));

/** The heads as parts, "Head 0" on. */
const headsOf = (values: readonly number[]) =>
	values.map((value, i) => ({ key: `h${String(i)}`, label: `Head ${String(i)}`, value }));

const seats = measure("Seats");

/** How many characters a picture's leaders are written in: its size with them, less its size without. */
const leadersSize = (scene: Scene) =>
	renderSvg(scene).length -
	renderSvg({ ...scene, nodes: scene.nodes.filter((node) => node.part !== "leader") }).length;

/** A parts chart's picture of the heads and a tail of `count`. */
function partsSvg(values: readonly number[], count: number, env: Env): string {
	return renderSvg(partsChart([...headsOf(values), ...tail(count)], { measure: seats }, env));
}

/** A stack's picture of three rows, each split into the heads and a tail of `count`. */
function stackSvg(values: readonly number[], count: number, env: Env): string {
	const parts = [...headsOf(values), ...tail(count)];
	const rows = ["North", "South", "West"].map((label) => ({ label }));
	const row = parts.map((part) => part.value);
	return renderSvg(
		stackChart(
			{ rows, parts: parts.map(({ key, label }) => ({ key, label })), values: rows.map(() => row) },
			{ measure: seats },
			env,
		),
	);
}

describe("a chart of a whole with parts folded into Other", () => {
	it.each([
		["a parts chart", partsSvg],
		["a stack", stackSvg],
	])("writes %s's picture about as large for 6,000 parts folded as for 60", (_kind, svgOf) => {
		fc.assert(
			fc.property(heads, roomyEnvs, (values, env) => {
				const few = svgOf(values, 60, env).length;
				const many = svgOf(values, 6000, env).length;
				expect(many - few).toBeLessThanOrEqual(MOST_GROWN);
			}),
			{ numRuns: 20 },
		);
	});

	// Found by the law above on CI (seed 289299820), which then let a picture grow by 1,024
	// characters in all: six heads of 1,000 and a tail of 600 in a picture 764 wide, where Other's
	// segment is 68 wide. "Other (60)" stands over it, as every label stands over its own, and
	// none is tied. "Other (6000)" is 79 wide and does not, so it is tied to its segment by a
	// leader, and with it every label on its line: seven leaders, 1,058 of the 1,071 characters
	// the picture grew by.
	it("grows a parts chart's picture by a leader for each segment and its counts' digits, no more, when the wider count ties its labels", () => {
		const env = { width: 764, height: 240, measure: tableMeasure, locale: "en-US" };
		const drawn = (count: number) =>
			partsChart(
				[...headsOf([1000, 1000, 1000, 1000, 1000, 1000]), ...tail(count)],
				{ measure: seats },
				env,
			);
		const few = drawn(60);
		const many = drawn(6000);
		expect(of(few, "leader", "path")).toHaveLength(0);
		expect(of(many, "leader", "path")).toHaveLength(SEGMENTS);
		const grown = renderSvg(many).length - renderSvg(few).length;
		expect(grown).toBeLessThanOrEqual(MOST_GROWN);
		expect(grown - leadersSize(many)).toBeLessThanOrEqual(DIGITS);
	});
});
