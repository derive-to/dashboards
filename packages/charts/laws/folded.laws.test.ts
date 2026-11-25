import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Env, measure, partsChart, renderSvg, stackChart } from "../src/index";
import { roomyEnvs } from "./arbitraries";

/**
 * A chart of a whole draws what it folds into Other as one: one segment under one key, named by
 * how many it holds, the first few of them by name in its summary. So its picture does not grow
 * with how many parts fold: a tail of 6,000 parts writes about what a tail of 60 adding up to as
 * much writes, but for the digits of its counts, and a wider count may move its labels from
 * over the bar to rows under it. A host learns what Other holds from `scene.left`, which lists
 * every part folded, never from the size of the picture.
 */

/**
 * The most the picture may grow by from 60 parts folded to 6,000: the digits of the counts and
 * labels moved under the bar. A key or a name for each part folded would be tens of kilobytes.
 */
const MOST_GROWN = 1024;

/** Parts with room of their own: the palette's six, as a whole past the palette has. */
const heads = fc.array(fc.integer({ min: 1_000, max: 90_000 }), { minLength: 6, maxLength: 6 });

/** A tail of `count` parts past the palette, each smaller than any head, adding up to 600 whatever the count. */
const tail = (count: number) =>
	Array.from({ length: count }, (_v, i) => ({
		key: `t${String(i)}`,
		label: `Tail ${String(i)}`,
		value: 600 / count,
	}));

const seats = measure("Seats");

/** A parts chart's picture of the heads and a tail of `count`. */
function partsSvg(values: readonly number[], count: number, env: Env): string {
	const rows = values.map((value, i) => ({
		key: `h${String(i)}`,
		label: `Head ${String(i)}`,
		value,
	}));
	return renderSvg(partsChart([...rows, ...tail(count)], { measure: seats }, env));
}

/** A stack's picture of three rows, each split into the heads and a tail of `count`. */
function stackSvg(values: readonly number[], count: number, env: Env): string {
	const own = values.map((value, i) => ({
		key: `h${String(i)}`,
		label: `Head ${String(i)}`,
		value,
	}));
	const parts = [...own, ...tail(count)];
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
});
