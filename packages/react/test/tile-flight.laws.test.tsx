import { AFTER_TOGETHER, MAX_TILES_PER_REQUEST } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tileBatch } from "../src/tile-batch";
import { ranked } from "../src/tile-priority";
import type { Companions } from "../src/tile-queries";

type Entry = readonly [string, string];

/** Tiles w0..w(n-1) with their keys, how many queries each has, a lead and a linked tile or none. */
const board = fc.integer({ min: 1, max: 140 }).chain((n) =>
	fc.record({
		entries: fc.constant(
			Array.from({ length: n }, (_, i): Entry => [`w${String(i)}`, `k${String(i)}`]),
		),
		queries: fc.array(fc.integer({ min: 1, max: 4 }), { minLength: n, maxLength: n }),
		lead: fc.option(fc.integer({ min: 0, max: n - 1 }), { nil: undefined }),
		linked: fc.option(fc.integer({ min: 0, max: n - 1 }), { nil: undefined }),
	}),
);

type Board = typeof board extends fc.Arbitrary<infer B> ? B : never;

const idOf = (at: number | undefined) => (at === undefined ? undefined : `w${String(at)}`);

/** The queries of each tile that has more than one. */
const companionsOf = ({ queries }: Board): Companions =>
	new Map(
		queries.flatMap((count, i) =>
			count === 1
				? []
				: [
						[
							`w${String(i)}`,
							{ lead: "main", others: ["a", "b", "c"].slice(0, count - 1) },
						] as const,
					],
		),
	);

/** Every request a board makes, one after another, until no tile is left. */
function requests(b: Board) {
	const priority = { leadWidget: idOf(b.lead), linkedWidget: idOf(b.linked) };
	const out: ReturnType<typeof tileBatch>[] = [];
	let left: readonly Entry[] = b.entries;
	while (left.length > 0) {
		const batch = tileBatch(ranked(left, priority), companionsOf(b));
		out.push(batch);
		const asked = new Set(batch.entries.map(([id]) => id));
		left = left.filter(([id]) => !asked.has(id));
	}
	return out;
}

/** A request's queries by name, one text each. */
const namesOf = (batch: ReturnType<typeof tileBatch>) =>
	asksOf(batch).map(({ widgetId, query = "main" }) => `${widgetId}:${query}`);

/** The tiles of its second part, by their place on the board. */
const restOf = ({ asks: { after = [] } }: ReturnType<typeof tileBatch>) =>
	after.map(({ widgetId }) => Number(widgetId.slice(1)));

const asksOf = ({ asks }: ReturnType<typeof tileBatch>) => [...asks.tiles, ...(asks.after ?? [])];

/** The first request of a board, which has tiles to ask for. */
function firstOf(b: Board) {
	const [first] = requests(b);
	if (first === undefined) throw new Error("A board asks for something.");
	return first;
}

describe("the requests a board asks for its tiles in", () => {
	it("ask for every query of every tile once, a tile whole, and never more than one may", () => {
		fc.assert(
			fc.property(board, (b) => {
				const all = requests(b);
				const names = all.map((each) => namesOf(each));
				expect(new Set(names.flat()).size).toBe(names.flat().length);
				expect(names.flat()).toHaveLength(b.queries.reduce((sum, count) => sum + count, 0));
				for (const each of all) {
					expect(asksOf(each).length).toBeGreaterThan(0);
					expect(asksOf(each).length).toBeLessThanOrEqual(MAX_TILES_PER_REQUEST);
				}
			}),
			{ numRuns: 300, seed: 20261226 },
		);
	});

	it("read what a person looks at first, linked before lead, and the rest in reading order", () => {
		fc.assert(
			fc.property(board, (b) => {
				const first = firstOf(b);
				const looked = [...new Set([idOf(b.linked), idOf(b.lead)])].filter(
					(id) => id !== undefined,
				);
				expect([...new Set(first.asks.tiles.map((t) => t.widgetId))]).toEqual(looked);
				const rest = restOf(first);
				expect(rest).toEqual(rest.toSorted((x, y) => x - y));
			}),
			{ numRuns: 300, seed: 20261227 },
		);
	});

	it("say which tiles come soon: the first part, and the next few of the rest not answered", () => {
		fc.assert(
			fc.property(board, fc.nat({ max: 50 }), (b, answered) => {
				const batch = firstOf(b);
				const now = batch.asks.tiles.length;
				const asks = asksOf(batch);
				const refused = { ok: false, error: { code: "TILE_FAILED", message: "No" } } as const;
				for (let i = now; i < Math.min(now + answered, asks.length); i++)
					batch.accept({ i, ...refused });
				const next = asks.slice(now + answered, now + answered + 2 * AFTER_TOGETHER);
				const soon = [...asks.slice(0, now), ...next].map((t) => `k${t.widgetId.slice(1)}`);
				expect(batch.soon()).toEqual(new Set(soon));
			}),
			{ numRuns: 300, seed: 20261228 },
		);
	});
});
