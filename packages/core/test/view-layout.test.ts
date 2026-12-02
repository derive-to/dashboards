import { array, assert, constantFrom, integer, property, record } from "fast-check";
import { describe, expect, it } from "vitest";
import { GRID_COLUMNS, type LayoutItem, layoutGaps, smallestFor, viewLayout } from "../src/index";

const KINDS = ["number", "line", "bar", "table", "list", "custom"] as const;
type Saved = LayoutItem & { kind: string };

/** Any saved layout, however it was left: overlapping, gapped, tiny, past the edge. */
const savedLayouts = array(
	record({
		kind: constantFrom(...KINDS),
		x: integer({ min: 0, max: 14 }),
		y: integer({ min: 0, max: 30 }),
		w: integer({ min: 1, max: 12 }),
		h: integer({ min: 1, max: 8 }),
	}),
	{ minLength: 1, maxLength: 12 },
).map((items): Saved[] => items.map((item, i) => ({ ...item, widget: `w${String(i)}` })));

const overlap = (a: LayoutItem, b: LayoutItem) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Each shown tile beside the kind it was saved with. */
const view = (saved: readonly Saved[]) => {
	const kinds = new Map(saved.map((item) => [item.widget, item.kind]));
	const shown = viewLayout(
		saved.map(({ kind: _kind, ...item }) => item),
		(widget) => kinds.get(widget),
	);
	return shown.map((item) => ({ item, kind: kinds.get(item.widget) }));
};

/** A tile drawn narrower or shorter than its kind reads at. */
const tooSmall = ({ item, kind }: { item: LayoutItem; kind: string | undefined }) =>
	Math.min(item.w - smallestFor(kind).w, item.h - smallestFor(kind).h) < 0;

/** Pairs of different tiles that share a cell. */
const clashes = (items: readonly LayoutItem[]) =>
	items.flatMap((a, n) => items.slice(n + 1).filter((b) => overlap(a, b)));

/** Rows from the top to the lowest tile that no tile covers. */
const emptyRows = (items: readonly LayoutItem[]) => {
	const bottom = Math.max(...items.map((i) => i.y + i.h));
	return Array.from({ length: bottom }, (_v, row) => row).filter(
		(row) => !items.some((i) => i.y <= row && row < i.y + i.h),
	);
};

/** Tiles with free space right above them that they could rise into. */
const floating = (items: readonly LayoutItem[]) =>
	items
		.filter((a) => a.y > 0)
		.filter((a) => !items.some((b) => b.widget !== a.widget && overlap(b, { ...a, y: a.y - 1 })));

describe("the layout a viewer sees", () => {
	it("never overlaps, never passes the edge, and never draws a tile smaller than it reads", () => {
		assert(
			property(savedLayouts, (saved) => {
				const shown = view(saved);
				const items = shown.map((s) => s.item);
				expect(items.map((i) => i.widget)).toEqual(saved.map((i) => i.widget));
				expect(clashes(items)).toEqual([]);
				expect(items.filter((i) => i.x + i.w > GRID_COLUMNS)).toEqual([]);
				expect(shown.filter((s) => tooSmall(s))).toEqual([]);
			}),
		);
	});

	it("leaves no gap in a row, no empty row, and no hole over a tile", () => {
		assert(
			property(savedLayouts, (saved) => {
				const items = view(saved).map((s) => s.item);
				expect(layoutGaps(items)).toEqual([]);
				expect(emptyRows(items)).toEqual([]);
				expect(floating(items)).toEqual([]);
			}),
		);
	});

	it("fills a row a removal left short, sharing its spare columns", () => {
		const saved = [
			{ widget: "a", x: 0, y: 0, w: 3, h: 2, kind: "number" },
			{ widget: "c", x: 6, y: 0, w: 3, h: 2, kind: "number" },
			{ widget: "d", x: 9, y: 0, w: 3, h: 2, kind: "number" },
			{ widget: "chart", x: 0, y: 2, w: 8, h: 4, kind: "line" },
			{ widget: "tiny", x: 8, y: 2, w: 2, h: 2, kind: "bar" },
		];
		expect(view(saved).map((s) => s.item)).toEqual([
			{ widget: "a", x: 0, y: 0, w: 4, h: 2 },
			{ widget: "c", x: 4, y: 0, w: 4, h: 2 },
			{ widget: "d", x: 8, y: 0, w: 4, h: 2 },
			{ widget: "chart", x: 0, y: 2, w: 8, h: 4 },
			{ widget: "tiny", x: 8, y: 2, w: 4, h: 4 },
		]);
	});

	it("gives every kind of chart the room its axes need, and a kind it does not know none of its own", () => {
		const charts = ["line", "bar", "area", "multiples", "heatmap", "funnel"];
		expect(charts.map((kind) => smallestFor(kind))).toEqual(charts.map(() => ({ w: 4, h: 3 })));
		expect(smallestFor("gauge")).toEqual({ w: 1, h: 1 });
		// A parts tile is one bar or a ring with its names: three columns and two rows hold it,
		// so a ring fits a quarter of the board beside three others.
		expect(smallestFor("parts")).toEqual({ w: 3, h: 2 });
		// A chart saved one column wide is drawn four wide, and the tile beside it moves over.
		const shown = view([
			{ widget: "grid", x: 0, y: 0, w: 1, h: 1, kind: "heatmap" },
			{ widget: "n", x: 1, y: 0, w: 2, h: 2, kind: "number" },
		]);
		expect(shown.filter((s) => tooSmall(s))).toEqual([]);
		expect(clashes(shown.map((s) => s.item))).toEqual([]);
	});

	it("leaves a layout that is already whole as it is", () => {
		const saved = [
			{ widget: "a", x: 0, y: 0, w: 6, h: 2, kind: "number" },
			{ widget: "b", x: 6, y: 0, w: 6, h: 2, kind: "number" },
			{ widget: "chart", x: 0, y: 2, w: 12, h: 4, kind: "bar" },
		];
		expect(view(saved).map((s) => s.item)).toEqual(saved.map(({ kind: _kind, ...item }) => item));
	});
});
