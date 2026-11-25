import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { measure, type SwarmPoint, swarmChart, tableMeasure } from "../src/index";

// Memory guards: what a chart keeps of its data between draws. What does not hang on the size
// (the data checked and read, its rows, its words) is kept while the data lives, so a resize
// does not work it out again. What hangs on the width (a swarm's handfuls, whose places across
// move with it) is kept for the last width only: a host that keeps its data and is resized
// across many widths, as a dragged window is, holds no more than one width's worth. Counted in
// the bytes the heap holds after a collection, so a fault that keeps every width (a fifth of a
// megabyte a width at this size) is far past the bound, and noise is far under it.

setFlagsFromString("--expose-gc");
/** The collector, made callable here as a test runner does not expose it. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the context's own `gc`, a function once the flag is set
const collect = runInNewContext("gc") as () => void;

/** The heap in use after a full collection, in megabytes. */
function heldNow(): number {
	collect();
	collect();
	return process.memoryUsage().heapUsed / 1e6;
}

/** A seeded stream of numbers from 0 to 1, the same on every run. */
function stream(seed: number): () => number {
	let s = seed;
	return () => {
		s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
		return s / 2_147_483_648;
	};
}

/** Accounts' health scores in four plans, most high and a tail low: rows that pile densely. */
function scores(count: number): SwarmPoint[] {
	const next = stream(4);
	return Array.from({ length: count }, (_v, i) => ({
		key: `a${String(i)}`,
		label: `Account ${String(i)}`,
		value: Math.round(next() < 0.12 ? 8 + next() * 40 : 62 + (next() + next()) * 18),
		group: `Plan ${String(i % 4)}`,
	}));
}

const score = measure("Health score");

/** The heap the same points keep after one draw, and after drawing at `widths` widths more. */
function keptAcross(points: readonly SwarmPoint[], widths: number) {
	const draw = (width: number) =>
		swarmChart(points, { measure: score }, { width, height: 320, measure: tableMeasure });
	draw(640);
	const once = heldNow();
	for (let i = 0; i < widths; i += 1) draw(400 + 3 * i);
	return heldNow() - once;
}

describe("memory guards: a chart drawn at many widths keeps one width's worth", () => {
	it("a swarm of five thousand points resized across eighty widths keeps under two megabytes more", () => {
		const points = scores(5000);
		expect(keptAcross(points, 80)).toBeLessThan(2);
	});
});
