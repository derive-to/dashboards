import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { together } from "../src/together";

/** A stream of `lines`, each when the scheduler lets it, that notes when it ends. */
async function* streamOf<T>(
	a: { s: fc.Scheduler; ended: number[]; at: number; fails: boolean },
	lines: readonly T[],
): AsyncGenerator<T> {
	try {
		for (const line of lines) {
			// oxlint-disable-next-line no-await-in-loop -- one line after another
			await a.s.schedule(Promise.resolve());
			yield line;
		}
		if (a.fails) throw new Error("cut off");
	} finally {
		a.ended.push(a.at);
	}
}

const streams = fc.array(fc.array(fc.nat(), { maxLength: 6 }), { maxLength: 5 });

describe("several streams read together", () => {
	it("give every line of each once, in that stream's order, and end when all have", async () => {
		await fc.assert(
			fc.asyncProperty(fc.scheduler(), streams, async (s, lists) => {
				const ended: number[] = [];
				const came: { at: number; line: number }[] = [];
				const reading = (async () => {
					const each = lists.map((lines, at) =>
						streamOf(
							{ s, ended, at, fails: false },
							lines.map((line) => ({ at, line })),
						),
					);
					for await (const line of together(each)) came.push(line);
				})();
				await s.waitFor(reading);
				const of = (at: number) => came.filter((c) => c.at === at).map((c) => c.line);
				expect(lists.map((_lines, at) => of(at))).toEqual(lists);
				expect(ended.toSorted((a, b) => a - b)).toEqual([...lists.keys()]);
			}),
			{ numRuns: 300, seed: 20261226 },
		);
	});

	it("end together: one that throws, or a reader that stops, ends them all", async () => {
		await fc.assert(
			fc.asyncProperty(fc.scheduler(), streams, fc.nat({ max: 4 }), async (s, lists, bad) => {
				fc.pre(bad < lists.length);
				const ended: number[] = [];
				const each = lists.map((lines, at) => streamOf({ s, ended, at, fails: at === bad }, lines));
				const reading = Array.fromAsync(together(each));
				await expect(s.waitFor(reading)).rejects.toThrow("cut off");
				expect(new Set(ended)).toEqual(new Set(lists.keys()));
			}),
			{ numRuns: 300, seed: 20261227 },
		);
	});
});
