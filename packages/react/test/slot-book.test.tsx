import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { type SplitSeries, seriesSlots } from "../src/series-slots";
import { collectionWork } from "./work";

// The book of palette places answers in time that grows with the values asked, not with their
// square: a treemap of ten thousand accounts asks for ten thousand places. Its places are the
// ones the book gave before it searched from where it last stopped; the book as it was is kept
// here as the reference, and the two are asked the same things in many seeded orders.

/** The book as it was, which walked every place given for each new value: the reference. */
function referenceBook() {
	const fields = new Map<string, Map<string, number>>();
	const declaredSlot = (series: SplitSeries): number | undefined => {
		const [column, ...more] = series.by;
		const [cell] = series.cells;
		if (column?.values === undefined || more.length > 0 || typeof cell !== "string")
			return undefined;
		const index = column.values.indexOf(cell);
		return index === -1 ? undefined : index;
	};
	const freeSlot = (taken: ReadonlyMap<string, number>, from: number) => {
		const used = new Set(taken.values());
		let slot = from;
		while (used.has(slot)) slot += 1;
		return slot;
	};
	return {
		of(series: SplitSeries): number {
			const field = series.by.map((c) => c.member ?? c.id).join("|");
			const taken = fields.get(field) ?? new Map<string, number>();
			fields.set(field, taken);
			const had = declaredSlot(series) ?? taken.get(series.key);
			const slot =
				had ?? freeSlot(taken, series.by.length === 1 ? (series.by[0]?.values?.length ?? 0) : 0);
			taken.set(series.key, slot);
			return slot;
		},
	};
}

/** A seeded stream of numbers from 0 to 1, the same on every run. */
function stream(seed: number): () => number {
	let s = seed;
	return () => {
		s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
		return s / 2_147_483_648;
	};
}

/** One of some things, by the stream. */
function pick<T>(next: () => number, from: readonly T[]): T {
	const one = from[Math.floor(next() * from.length) % from.length];
	if (one === undefined) throw new Error("Nothing to pick from.");
	return one;
}

/** What a field may declare over a dashboard's life: nothing, then its values, in some order. */
const DECLARED: readonly { values?: readonly string[] }[] = [
	{},
	{ values: ["a", "b"] },
	{ values: ["b", "c", "a"] },
	{ values: ["c"] },
	{ values: ["e", "d", "c", "b", "a"] },
];
const CELLS: readonly ResultCell[] = ["a", "b", "c", "d", "e", "f", "g", 1, 2, null];

const column = (member: string, declared: { values?: readonly string[] } = {}): ResultColumn => ({
	id: member,
	role: "dimension",
	label: member,
	type: "string",
	member,
	...declared,
});

/** A value asked of the book: of one field or a pair of fields, each declaring what it may then. */
function asked(next: () => number): SplitSeries {
	const by = [column(pick(next, ["status", "plan"]), pick(next, DECLARED))];
	const pair = next() < 0.2 ? [column("region")] : [];
	const cells = [...by, ...pair].map(() => pick(next, CELLS));
	return { by: [...by, ...pair], key: JSON.stringify(cells), cells };
}

/** The places two books give, asked the same values in one seeded order. */
function placesOf(seed: number) {
	const next = stream(seed);
	const asks = Array.from({ length: 40 }, () => asked(next));
	const book = seriesSlots();
	const reference = referenceBook();
	return { got: asks.map((one) => book.of(one)), want: asks.map((one) => reference.of(one)) };
}

const SEEDS = Array.from({ length: 2000 }, (_v, i) => i + 1);

describe("the book of palette places", () => {
	it("gives every value the place the book gave before, in many orders, as fields declare their values", () => {
		const all = SEEDS.map((seed) => placesOf(seed));
		expect(all.map((one) => one.got)).toEqual(all.map((one) => one.want));
	});
});

// Ten times the values asked may take at most about ten times the work (twenty, for slack).
const GROWTH = 20;

/** A book asked for `count` new values of one field, after the values the field declares. */
const asking = (count: number, declared: { values?: readonly string[] }) => () => {
	const book = seriesSlots();
	const by = [column("account", declared)];
	for (let i = 0; i < count; i += 1) {
		const cells = [`account ${String(i)}`];
		book.of({ by, key: JSON.stringify(cells), cells });
	}
};

describe("benchmark guard: ten times the values asked of the book take at most about ten times the work", () => {
	it.each([
		["a field that declares nothing", {}],
		["a field that declares three values", { values: ["a", "b", "c"] }],
	])("%s", (_name, declared) => {
		const small = collectionWork(asking(200, declared));
		const large = collectionWork(asking(2000, declared));
		expect(small).toBeGreaterThan(0);
		expect(large).toBeLessThanOrEqual(GROWTH * small);
	});
});
