import { describe, expect, it } from "vitest";
import {
	type CommandBody,
	type Doc,
	emptyDoc,
	freeSpot,
	lockChanged,
	placeItem,
	reduce,
	type Widget,
} from "../src/index";

/**
 * `widget.update`, `widget.move` and the tab commands are not in the Lean model yet, so this checks the same
 * invariants by brute force: after every sequence of up to three commands, every placed widget
 * exists, each widget is placed once, no two places on a tab overlap, and the lock is untouched.
 */

const widget: Widget = { kind: "number", title: "Jobs", queries: {} };
const start: Doc = {
	...emptyDoc("Two tabs"),
	tabs: [
		{ id: "main", title: "Overview", layout: [] },
		{ id: "more", title: "More", layout: [] },
	],
};

const COMMANDS: readonly CommandBody[] = [
	{ type: "widget.add", tab: "main", id: "a", widget, at: { x: 0, y: 0, w: 6, h: 3 } },
	{ type: "widget.add", tab: "main", id: "b", widget, at: { x: 0, y: 0, w: 6, h: 3 } },
	{ type: "widget.remove", id: "a" },
	{ type: "widget.update", id: "a", title: "Renamed", kind: "bar" },
	{ type: "widget.update", id: "b", title: "" },
	{ type: "widget.move", id: "a", tab: "more", at: { x: 0, y: 0, w: 4, h: 2 } },
	{ type: "widget.move", id: "b", tab: "main", at: { x: 2, y: 0, w: 6, h: 3 } },
	{ type: "widget.move", id: "a", tab: "gone", at: { x: 0, y: 0, w: 4, h: 2 } },
	{ type: "widget.move", id: "a", tab: "main", at: { x: 0, y: 5, w: 6, h: 3 } },
	{ type: "tab.add", id: "third", title: "Third", at: 0 },
	{ type: "tab.update", id: "more", title: "" },
	{ type: "tab.move", id: "main", to: 5 },
	{ type: "tab.remove", id: "more" },
	{ type: "tab.remove", id: "main" },
];

const SEQUENCES = [
	...COMMANDS.map((a) => [a]),
	...COMMANDS.flatMap((a) => COMMANDS.map((b) => [a, b])),
	...COMMANDS.flatMap((a) => COMMANDS.flatMap((b) => COMMANDS.map((c) => [a, b, c]))),
];

function run(commands: readonly CommandBody[], from: Doc = start): Doc {
	return commands.reduce((doc, command) => {
		const outcome = reduce(doc, command);
		return outcome.ok ? outcome.doc : doc;
	}, from);
}

const overlaps = (
	p: { x: number; y: number; w: number; h: number },
	q: { x: number; y: number; w: number; h: number },
) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

function broken(doc: Doc): string | null {
	const placed = doc.tabs.flatMap((tab) => tab.layout.map((item) => item.widget));
	if (placed.some((id) => !(id in doc.widgets))) return "a placed widget does not exist";
	if (new Set(placed).size !== placed.length) return "a widget is placed twice";
	if (Object.keys(doc.widgets).some((id) => !placed.includes(id))) return "a widget is not placed";
	for (const tab of doc.tabs)
		for (const [i, p] of tab.layout.entries())
			if (tab.layout.slice(i + 1).some((q) => overlaps(p, q))) return `places overlap on ${tab.id}`;
	return null;
}

/** Whether any command, applied after the sequence, changes the lock. */
const touchesLock = (before: Doc) =>
	COMMANDS.some((command) => {
		const outcome = reduce(before, command);
		return outcome.ok && lockChanged(before, outcome.doc);
	});

const codeOf = (doc: Doc, command: CommandBody) => {
	const outcome = reduce(doc, command);
	return outcome.ok ? "ok" : outcome.issue.code;
};

describe("updating and moving widgets", () => {
	it("keep every layout invariant after every sequence of up to three commands", () => {
		const failures = SEQUENCES.map((sequence) => ({ sequence, why: broken(run(sequence)) })).filter(
			(f) => f.why !== null,
		);
		expect(failures).toEqual([]);
	});

	it("never touch the lock or the document they were given", () => {
		for (const sequence of SEQUENCES) {
			const before = run(sequence);
			const copy = structuredClone(before);
			expect(touchesLock(before)).toBe(false);
			expect(before).toEqual(copy);
		}
	});

	it("move a widget between tabs, swap a moved one, and push down what a resized one lands on", () => {
		const doc = run([COMMANDS[0], COMMANDS[1], COMMANDS[6]].filter((c) => c !== undefined));
		expect(doc.tabs[0]?.layout).toEqual([
			{ widget: "a", x: 0, y: 3, w: 6, h: 3 },
			{ widget: "b", x: 0, y: 0, w: 6, h: 3 },
		]);
		const wider: CommandBody = {
			type: "widget.move",
			id: "b",
			tab: "main",
			at: { x: 2, y: 0, w: 8, h: 3 },
		};
		const pushed = run([COMMANDS[0], COMMANDS[1], wider].filter((c) => c !== undefined));
		expect(pushed.tabs[0]?.layout).toEqual([
			{ widget: "b", x: 2, y: 0, w: 8, h: 3 },
			{ widget: "a", x: 0, y: 3, w: 6, h: 3 },
		]);
		const moved = run([COMMANDS[0], COMMANDS[5]].filter((c) => c !== undefined));
		expect(moved.tabs.map((tab) => tab.layout.map((item) => item.widget))).toEqual([[], ["a"]]);
	});

	it("set a widget's description, and remove it with an empty one", () => {
		const added = [COMMANDS[0]].filter((c) => c !== undefined);
		const said = run([...added, { type: "widget.update", id: "a", description: "Open work" }]);
		expect(said.widgets.a?.description).toBe("Open work");
		const kept = run([
			...added,
			{ type: "widget.update", id: "a", description: "Open work" },
			{ type: "widget.update", id: "a", title: "Renamed" },
		]);
		expect(kept.widgets.a).toMatchObject({ title: "Renamed", description: "Open work" });
		const cleared = run([
			...added,
			{ type: "widget.update", id: "a", description: "Open work" },
			{ type: "widget.update", id: "a", description: "" },
		]);
		expect(cleared.widgets.a?.description).toBeUndefined();
	});

	it("refuse an empty title, an unknown widget and an unknown tab with their reasons", () => {
		const doc = run([COMMANDS[0]].filter((c) => c !== undefined));
		const refused: CommandBody[] = [
			{ type: "widget.update", id: "a", title: "" },
			{ type: "widget.update", id: "z", title: "Z" },
			{ type: "widget.move", id: "a", tab: "gone", at: { x: 0, y: 0, w: 1, h: 1 } },
		];
		const codes = refused.map((command) => codeOf(doc, command));
		expect(codes).toEqual(["TITLE_EMPTY", "WIDGET_UNKNOWN", "TAB_UNKNOWN"]);
	});

	it("place a new widget in the first free spot that fits, from the top", () => {
		const layout = [
			{ widget: "a", x: 0, y: 0, w: 12, h: 2 },
			{ widget: "b", x: 0, y: 2, w: 6, h: 4 },
		];
		expect(freeSpot(layout, { w: 6, h: 4 })).toEqual({ x: 6, y: 2, w: 6, h: 4 });
		expect(freeSpot(layout, { w: 8, h: 2 })).toEqual({ x: 0, y: 6, w: 8, h: 2 });
		expect(freeSpot([], { w: 20, h: 1 })).toEqual({ x: 0, y: 0, w: 12, h: 1 });
		// A narrow tile fills the empty right half of row one, not a new row at the bottom.
		const halfEmpty = [
			{ widget: "a", x: 0, y: 0, w: 6, h: 2 },
			{ widget: "b", x: 0, y: 2, w: 12, h: 4 },
		];
		expect(freeSpot(halfEmpty, { w: 3, h: 2 })).toEqual({ x: 6, y: 0, w: 3, h: 2 });
		expect(freeSpot(halfEmpty, { w: 6, h: 4 })).toEqual({ x: 0, y: 6, w: 6, h: 4 });
	});

	it("close the rows a move or a removal leaves empty", () => {
		const doc = run(
			[COMMANDS[0], COMMANDS[1], COMMANDS[6], COMMANDS[2]].filter((c) => c !== undefined),
		);
		expect(doc.tabs[0]?.layout).toEqual([{ widget: "b", x: 0, y: 0, w: 6, h: 3 }]);
		const low: CommandBody = {
			type: "widget.move",
			id: "a",
			tab: "main",
			at: { x: 0, y: 9, w: 6, h: 3 },
		};
		const moved = run([COMMANDS[0], COMMANDS[1], low].filter((c) => c !== undefined));
		expect(moved.tabs[0]?.layout.map((i) => [i.widget, i.y])).toEqual([
			["a", 3],
			["b", 0],
		]);
	});

	it("swap two stacked widgets when the top one is dragged below the other", () => {
		const column = [
			{ widget: "a", x: 0, y: 0, w: 6, h: 2 },
			{ widget: "b", x: 0, y: 2, w: 6, h: 2 },
		];
		expect(placeItem(column, { widget: "a", x: 0, y: 3, w: 6, h: 2 })).toEqual([
			{ widget: "a", x: 0, y: 2, w: 6, h: 2 },
			{ widget: "b", x: 0, y: 0, w: 6, h: 2 },
		]);
	});

	it("swap a dropped tile with the one it mostly lands on, moving nothing else", () => {
		const board = [
			{ widget: "a", x: 0, y: 0, w: 3, h: 3 },
			{ widget: "b", x: 3, y: 0, w: 3, h: 3 },
			{ widget: "c", x: 6, y: 0, w: 3, h: 3 },
			{ widget: "d", x: 0, y: 3, w: 8, h: 6 },
		];
		// Dropped across b and the top of d: it takes b's place, and b takes its own.
		expect(placeItem(board, { widget: "a", x: 2, y: 1, w: 3, h: 3 })).toEqual([
			{ widget: "a", x: 3, y: 0, w: 3, h: 3 },
			{ widget: "b", x: 0, y: 0, w: 3, h: 3 },
			{ widget: "c", x: 6, y: 0, w: 3, h: 3 },
			{ widget: "d", x: 0, y: 3, w: 8, h: 6 },
		]);
	});

	it("leave other tabs' spacing alone, and settle a drop far down in one step", () => {
		const spaced: Doc = {
			...start,
			widgets: { a: widget, b: widget },
			tabs: [
				{ id: "main", title: "Overview", layout: [{ widget: "a", x: 0, y: 0, w: 6, h: 3 }] },
				{ id: "more", title: "More", layout: [{ widget: "b", x: 0, y: 7, w: 6, h: 3 }] },
			],
		};
		const far: CommandBody = {
			type: "widget.move",
			id: "a",
			tab: "main",
			at: { x: 0, y: 9999, w: 6, h: 3 },
		};
		expect(run([far], spaced).tabs.map((t) => t.layout.map((i) => i.y))).toEqual([[0], [7]]);
	});
});
