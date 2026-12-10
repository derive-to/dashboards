import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nextFlight } from "../src/tile-priority";

type Entry = readonly [string, string];

/** Tiles w0..w(n-1) with their keys, a lead and a linked tile among them or none. */
const board = fc.integer({ min: 1, max: 140 }).chain((n) =>
	fc.record({
		entries: fc.constant(
			Array.from({ length: n }, (_, i): Entry => [`w${String(i)}`, `k${String(i)}`]),
		),
		lead: fc.option(fc.integer({ min: 0, max: n - 1 }), { nil: undefined }),
		linked: fc.option(fc.integer({ min: 0, max: n - 1 }), { nil: undefined }),
		most: fc.integer({ min: 1, max: 60 }),
	}),
);

type Board = typeof board extends fc.Arbitrary<infer B> ? B : never;

const idOf = (at: number | undefined) => (at === undefined ? undefined : `w${String(at)}`);

/** Every stream a board asks for, one after another, until no tile is missing. */
function streams({ entries, lead, linked, most }: Board) {
	const priority = { leadWidget: idOf(lead), linkedWidget: idOf(linked) };
	const out: { ids: string[]; looked: boolean }[] = [];
	let missing: readonly Entry[] = entries;
	while (missing.length > 0) {
		const next = nextFlight(missing, priority, most);
		const ids = next.entries.map(([id]) => id);
		out.push({ ids, looked: next.looked });
		missing = missing.filter(([id]) => !ids.includes(id));
	}
	return out;
}

/** The first stream the rule asks for: the looked-at tiles (linked first), else reading order. */
function firstStream({ entries, lead, linked, most }: Board) {
	const looked = [idOf(linked), idOf(lead)].filter((id) => id !== undefined);
	const unique = [...new Set(looked)];
	return (unique.length > 0 ? unique : entries.map(([id]) => id)).slice(0, most);
}

describe("the next tile stream", () => {
	it("asks for the tiles a person looks at alone, then the rest in reading order, until all are asked", () => {
		fc.assert(
			fc.property(board, (b) => {
				const all = streams(b);
				const looked = new Set([idOf(b.lead), idOf(b.linked)]);
				// Never empty, never more than the cap.
				expect(Math.min(...all.map((s) => s.ids.length))).toBeGreaterThan(0);
				expect(Math.max(...all.map((s) => s.ids.length))).toBeLessThanOrEqual(b.most);
				// Every tile is asked once.
				expect(all.flatMap((s) => s.ids).toSorted()).toEqual(
					b.entries.map(([id]) => id).toSorted(),
				);
				// The first stream holds the looked-at tiles alone, else the first in reading order.
				expect(all[0]?.ids).toEqual(firstStream(b));
				// A stream says whether it holds looked-at tiles.
				expect(all.map((s) => s.looked)).toEqual(
					all.map((s) => s.ids.some((id) => looked.has(id))),
				);
				// A stream of the rest keeps reading order.
				const rest = all
					.filter((s) => !s.looked)
					.map((s) => s.ids.map((id) => Number(id.slice(1))));
				expect(rest).toEqual(rest.map((order) => order.toSorted((x, y) => x - y)));
			}),
			{ numRuns: 400, seed: 20261209 },
		);
	});
});
