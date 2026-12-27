import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	duplicateCommands,
	edgeMoved,
	flowed,
	inColumns,
	insertedBelow,
	layoutHolds,
	layoutRows,
	placedBeside,
	rowEvened,
	rowPlaced,
	rowsMoved,
	stackedUnder,
	toTabCommands,
	widened,
} from "../src/document/arranging";
import { compact, packInto } from "../src/document/layout";
import { reduceAll } from "../src/document/reduce";
import { readingOrder } from "../src/document/stacked";
import type { Doc, LayoutItem } from "../src/document/types";

// Every way of arranging tiles gives a layout a tab can hold: each tile once, inside the grid,
// none over another. The server keeps it as it is (`tab.arrange`), so a preview is what is saved.

const item = fc.record({
	x: fc.nat(11),
	y: fc.nat(10),
	w: fc.integer({ min: 1, max: 12 }),
	h: fc.integer({ min: 1, max: 4 }),
});
const layouts = fc.array(item, { minLength: 1, maxLength: 8 }).map((places): LayoutItem[] =>
	compact(
		packInto(
			[],
			places.map((at, i) => ({ widget: `w${String(i)}`, ...at })),
		),
	),
);
const least = () => ({ w: 2, h: 1 });
const names = (layout: readonly LayoutItem[]) => layout.map((i) => i.widget).toSorted();
const pick = fc.nat(7);
const nth = (layout: readonly LayoutItem[], n: number) => {
	const found = layout[n % layout.length];
	if (found === undefined) throw new Error("an empty layout");
	return found;
};

const docOf = (layout: readonly LayoutItem[], other: readonly LayoutItem[] = []): Doc => ({
	specVersion: 1,
	meta: { title: "Board" },
	tabs: [
		{ id: "one", title: "One", layout },
		{ id: "two", title: "Two", layout: other },
	],
	widgets: Object.fromEntries(
		[...layout, ...other].map((i) => [i.widget, { kind: "note", title: i.widget, queries: {} }]),
	),
	controls: [],
	scope: { bySource: {} },
	ext: { app: { v: 1, widgets: { w0: { colour: "red" } } } as { v: number } },
});

const layoutOf = (doc: Doc, id: string) => doc.tabs.find((tab) => tab.id === id)?.layout ?? [];

describe("every arrangement is one a tab can hold", () => {
	const kept = (before: readonly LayoutItem[], after: readonly LayoutItem[] | undefined) => {
		if (after === undefined) return;
		expect(names(after)).toEqual(names(before));
		expect(layoutHolds(after)).toBe(true);
		// The server draws it exactly so.
		const saved = reduceAll(docOf(before), [{ type: "tab.arrange", id: "one", layout: after }]);
		expect(saved.ok && saved.doc.tabs[0]?.layout).toEqual(after);
	};

	it("rows moved, placed and evened; tiles beside, widened and by a shared edge", () => {
		fc.assert(
			fc.property(layouts, pick, pick, fc.integer({ min: 1, max: 12 }), (layout, a, b, w) => {
				const [one, two] = [nth(layout, a), nth(layout, b)];
				kept(layout, rowsMoved(layout, [one.widget, two.widget], -1));
				kept(layout, rowsMoved(layout, [one.widget, two.widget], 1));
				kept(layout, rowPlaced(layout, one.widget, b % (layoutRows(layout).length + 1)));
				kept(layout, rowEvened(layout, one.widget));
				kept(layout, widened(layout, one.widget, w));
				kept(layout, edgeMoved(layout, { ...one, w: Math.min(w, 12 - one.x) }, least));
				for (const side of ["left", "right"] as const)
					kept(layout, placedBeside(layout, one, { target: two.widget, side }, least));
				for (const side of ["left", "right"] as const)
					kept(layout, stackedUnder(layout, one.widget, side));
				kept(layout, flowed(layout));
				for (const columns of [2, 3, 4] as const) kept(layout, inColumns(layout, columns));
			}),
		);
	});

	it("leaves a tile past the shared edge alone: a tile that would grow over it moves no edge", () => {
		const layout = [
			{ widget: "tall", x: 3, y: 0, w: 2, h: 2 },
			{ widget: "beside", x: 5, y: 0, w: 4, h: 1 },
			{ widget: "past", x: 6, y: 1, w: 1, h: 1 },
		];
		const to = (w: number) => edgeMoved(layout, { widget: "tall", x: 3, y: 0, w, h: 2 }, least);
		expect(to(4)).toBeUndefined();
		expect(to(3)?.find((i) => i.widget === "beside")).toMatchObject({ x: 6, w: 3 });
	});

	it("keeps the reading order when a tab is laid out again in rows", () => {
		fc.assert(
			fc.property(layouts, (layout) => {
				const order = (of: readonly LayoutItem[]) => readingOrder(of).map((i) => i.widget);
				expect(order(flowed(layout))).toEqual(order(layout));
			}),
		);
	});
});

describe("rows", () => {
	it("moved up and back down are where they were", () => {
		fc.assert(
			fc.property(layouts, pick, (layout, a) => {
				const { widget } = nth(layout, a);
				// The first row has nowhere up to go.
				fc.pre(layoutRows(layout)[0]?.every((i) => i.widget !== widget) === true);
				const there = rowsMoved(layout, [widget], -1);
				expect(rowsMoved(there, [widget], 1).toSorted(byName)).toEqual(layout.toSorted(byName));
			}),
		);
	});

	it("are one where its host named it so, though a line parts its tiles", () => {
		const stackedPair = [
			{ widget: "a", x: 0, y: 0, w: 6, h: 2, row: "r" },
			{ widget: "b", x: 0, y: 2, w: 6, h: 2, row: "r" },
			{ widget: "c", x: 0, y: 4, w: 6, h: 2 },
		];
		expect(layoutRows(stackedPair).map((row) => row.map((i) => i.widget))).toEqual([
			["a", "b"],
			["c"],
		]);
		expect(rowsMoved(stackedPair, ["b"], 1).find((i) => i.widget === "a")).toMatchObject({
			y: 2,
			row: "r",
		});
	});
});

const byName = (a: LayoutItem, b: LayoutItem) => a.widget.localeCompare(b.widget);

describe("widgets taken elsewhere", () => {
	it("leave one tab for another in one edit, none lost", () => {
		fc.assert(
			fc.property(layouts, layouts, fc.array(pick, { minLength: 1 }), (from, to, picks) => {
				const other = to.map((i) => ({ ...i, widget: `t${i.widget}` }));
				const ids = [...new Set(picks.map((n) => nth(from, n).widget))];
				const doc = docOf(from, other);
				const moved = reduceAll(doc, toTabCommands(doc, "one", ids, "two"));
				if (!moved.ok) throw new Error(moved.issue.message);
				const here = layoutOf(moved.doc, "two");
				expect(names(here)).toEqual([...names(other), ...ids].toSorted());
				expect(layoutHolds(here)).toBe(true);
				// What was on the other tab has not moved.
				expect(here).toEqual(expect.arrayContaining(other));
			}),
		);
	});

	it("are copied with what an app keeps about them, the rest in its order", () => {
		fc.assert(
			fc.property(layouts, fc.array(pick, { minLength: 1 }), (layout, picks) => {
				const ids = new Map(
					picks.map((n) => {
						const { widget } = nth(layout, n);
						return [widget, `copy-${widget}`];
					}),
				);
				const doc = docOf(layout);
				const [tab] = doc.tabs;
				if (tab === undefined) throw new Error("no tab");
				const copied = reduceAll(doc, duplicateCommands(doc, tab, ids));
				if (!copied.ok) throw new Error(copied.issue.message);
				const here = layoutOf(copied.doc, "one");
				expect(names(here)).toEqual([...names(layout), ...ids.values()].toSorted());
				expect(layoutHolds(here)).toBe(true);
				const facts = Reflect.get(copied.doc.ext?.["app"] ?? {}, "widgets") as object;
				expect(Object.hasOwn(facts, "copy-w0")).toBe(ids.has("w0"));
			}),
		);
	});

	it("go under the row they are put below", () => {
		fc.assert(
			fc.property(layouts, pick, (layout, a) => {
				const { widget } = nth(layout, a);
				const block = [{ widget: "new", x: 0, y: 0, w: 12, h: 2 }];
				const after = insertedBelow(layout, widget, block);
				expect(layoutHolds(after)).toBe(true);
				const rows = layoutRows(after);
				const at = rows.findIndex((row) => row.some((i) => i.widget === widget));
				expect(rows[at + 1]?.map((i) => i.widget)).toEqual(["new"]);
			}),
		);
	});
});
