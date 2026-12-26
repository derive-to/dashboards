import { describe, expect, it } from "vitest";
import { type Doc, kindsWith, MAX_TILES_PER_REQUEST, tilesToOpen, type Widget } from "../src/index";

const kinds = kindsWith();
const main = { kind: "aggregate", source: "task", measures: [] } as const;
const MAIN = { main };
const widget = (kind: string, queries: Widget["queries"] = MAIN): Widget => ({
	kind,
	title: kind,
	queries,
});

/** A dashboard of tabs, each its widgets in reading order, saved in the other order. */
const docOf = (tabs: Record<string, Record<string, Widget>>): Doc => ({
	specVersion: 1,
	meta: { title: "Opening" },
	tabs: Object.entries(tabs).map(([id, widgets]) => ({
		id,
		title: id,
		layout: Object.keys(widgets)
			.map((name, y) => ({ widget: name, x: 0, y, w: 6, h: 2 }))
			.toReversed(),
	})),
	widgets: Object.assign({}, ...Object.values(tabs)),
	controls: [],
	scope: { bySource: {} },
});

const bars = (count: number, name = "w") =>
	Object.fromEntries(Array.from({ length: count }, (_, i) => [`${name}${i}`, widget("bar")]));
const named = (tiles: readonly { widgetId: string }[]) => tiles.map((tile) => tile.widgetId);

describe("the tiles an opening reads for a tab", () => {
	const doc = docOf({ one: bars(6), two: bars(2, "second") });

	it("are its first widgets in reading order, then the next ones", () => {
		const { tiles, after } = tilesToOpen(kinds, doc, { first: 2, after: 3 });
		expect([named(tiles), named(after)]).toEqual([
			["w0", "w1"],
			["w2", "w3", "w4"],
		]);
		expect(named(tilesToOpen(kinds, doc, { id: "two", first: 9 }).tiles)).toEqual([
			"second0",
			"second1",
		]);
	});

	it("are none where the tab is gone, or the dashboard has no tab", () => {
		const none = { tiles: [], after: [] };
		expect(tilesToOpen(kinds, doc, { id: "gone", first: 4 })).toEqual(none);
		expect(tilesToOpen(kinds, docOf({}), { first: 4 })).toEqual(none);
	});

	it("name each query a widget has, and leave out a widget with none", () => {
		const several = docOf({
			one: {
				change: widget("number", { trend: main, main }),
				words: widget("text", {}),
				own: widget("a kind this server was not told of"),
			},
		});
		const { tiles } = tilesToOpen(kinds, several, { first: 3 });
		expect(tiles).toContainEqual({ widgetId: "change" });
		expect(tiles).toContainEqual({ widgetId: "own" });
		expect(named(tiles)).not.toContain("words");
	});

	it("never pass what one request may ask for, whatever is asked and however long the tab", () => {
		const long = docOf({ one: bars(MAX_TILES_PER_REQUEST * 2) });
		const { tiles, after } = tilesToOpen(kinds, long, { first: 30, after: MAX_TILES_PER_REQUEST });
		expect(tiles).toHaveLength(30);
		expect(after).toHaveLength(MAX_TILES_PER_REQUEST - 30);
	});
});
