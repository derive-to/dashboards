import { describe, expect, it } from "vitest";
import {
	type CommandBody,
	canonical,
	clashesOf,
	commandsBetween,
	type Doc,
	diffDocs,
	emptyDoc,
	normalDoc,
	reduce,
	reduceAll,
	type StoredQuery,
	takeTheirs,
	type Widget,
} from "../src/index";

/**
 * The laws a host's own document rests on when it is saved as edits: the edits between two
 * documents make the second from the first, exactly, whatever the two are; there are none between
 * a document and itself; and two people's edits of different things both stay.
 */

const query = (source: string): StoredQuery => ({ kind: "aggregate", source, measures: [] });
const widget: Widget = {
	kind: "number",
	title: "Jobs",
	queries: { main: query("t") },
	display: { colors: { a: "red", b: "blue" }, full: true },
};
/** An app's own data, as it is stored: what is in it beside its version is the app's to type. */
const notes: { v: number; widgets: object; list: number[] } = {
	v: 1,
	widgets: { a: { text: "hi" }, b: { text: "yo" } },
	list: [1],
};
const start: Doc = {
	...emptyDoc("Board"),
	tabs: [
		{ id: "main", title: "Overview", layout: [{ widget: "a", x: 0, y: 0, w: 4, h: 3 }] },
		{ id: "more", title: "More", layout: [{ widget: "b", x: 0, y: 0, w: 4, h: 3 }] },
	],
	widgets: { a: widget, b: { ...widget, title: "Pay" } },
	controls: ["p", "q", "r"].map((id) => ({ id, label: id, kind: "filters" as const })),
	scope: {
		bySource: { t: { id: "f", member: "t.p", op: "equals", values: ["x"] } },
		lock: ["l", "m"].map((id) => ({
			id,
			on: "t",
			filter: { id: "f", member: "t.p", op: "equals" as const, values: [id] },
		})),
	},
	ext: { notes },
};

const EDITS: readonly CommandBody[] = [
	{ type: "widget.add", tab: "main", id: "c", widget, at: { x: 4, y: 0, w: 4, h: 3 } },
	{ type: "widget.remove", id: "a" },
	{ type: "widget.update", id: "a", title: "", description: "Said" },
	{ type: "widget.update", id: "a", options: { set: { full: null }, remove: ["colors"] } },
	{ type: "widget.update", id: "a", options: { in: "colors", set: { a: "green" } } },
	{ type: "widget.update", id: "a", kind: "table", display: {} },
	{ type: "widget.setQuery", id: "a", name: "goal", query: query("u") },
	{ type: "widget.removeQuery", id: "a", name: "main" },
	{ type: "widget.move", id: "a", tab: "more", at: { x: 0, y: 0, w: 6, h: 2, row: "r" } },
	{ type: "tab.add", id: "new", title: "New", at: 0 },
	{ type: "tab.move", id: "main", to: 1 },
	{ type: "tab.remove", id: "more" },
	{
		type: "tab.arrange",
		id: "main",
		layout: [
			{ widget: "b", x: 6, y: 1, w: 6, h: 4 },
			{ widget: "gone", x: 0, y: 0, w: 1, h: 1 },
			{ widget: "a", x: 0, y: 9, w: 6, h: 4 },
		],
	},
	{ type: "control.move", id: "r", to: 0 },
	{ type: "control.remove", id: "q" },
	{ type: "control.update", control: { id: "p", label: "P", kind: "filters" } },
	{ type: "control.add", control: { id: "s", label: "S", kind: "filters" } },
	{ type: "scope.set", bySource: { t: null }, timezone: "UTC" },
	{ type: "lock.remove", id: "l" },
	{
		type: "lock.set",
		entry: { id: "l", on: "t", filter: { id: "f", member: "t.p", op: "equals", values: ["z"] } },
	},
	{ type: "ext.set", app: "notes", v: 2, edit: { in: "widgets", set: { a: { text: "yes" } } } },
	{ type: "ext.set", app: "other", v: 1, edit: {} },
	{ type: "ext.remove", app: "notes" },
];

const run = (commands: readonly CommandBody[], from: Doc = start): Doc =>
	commands.reduce((doc, c) => {
		const outcome = reduce(doc, c);
		return outcome.ok ? outcome.doc : doc;
	}, from);

/** Every document up to two edits away, each once. */
const DOCS: readonly Doc[] = [
	...new Map(
		[[], ...EDITS.map((a) => [a]), ...EDITS.flatMap((a) => EDITS.map((b) => [a, b]))].map(
			(sequence) => {
				const doc = run(sequence);
				return [canonical(doc), doc] as const;
			},
		),
	).values(),
];
/** One edit away: every pair of these is tried both ways. */
const NEAR: readonly Doc[] = [start, ...EDITS.map((a) => run([a])), emptyDoc("Empty")];

const applied = (doc: Doc, commands: readonly CommandBody[]): Doc | string => {
	const outcome = reduceAll(doc, commands);
	return outcome.ok ? outcome.doc : outcome.issue.message;
};
const lands = (from: Doc, to: Doc) => {
	const landed = applied(normalDoc(from), commandsBetween(from, to));
	expect(typeof landed === "string" ? landed : canonical(normalDoc(landed))).toBe(
		canonical(normalDoc(to)),
	);
};

describe("the edits between two documents", () => {
	it("make the second from the first, and are none when the two are the same", () => {
		for (const to of DOCS) {
			for (const from of NEAR) {
				lands(from, to);
				lands(to, from);
			}
			expect(commandsBetween(to, to)).toEqual([]);
		}
	});

	it("are none exactly when the change list is empty", () => {
		for (const from of NEAR)
			for (const to of DOCS) {
				const [a, b] = [normalDoc(from), normalDoc(to)];
				expect(commandsBetween(a, b).length === 0).toBe(diffDocs(a, b).length === 0);
			}
	});
});

describe("two people's edits of one document", () => {
	const saved = (mine: Doc, theirs: Doc) => run(commandsBetween(start, mine), theirs);
	const at = (body: CommandBody) => clashesOf(start, run([body]), run([body])).length;

	it("never clash when both made the same change", () => {
		for (const body of EDITS) expect(at(body)).toBe(0);
	});

	it("both stay when they do not clash, whichever is saved last", () => {
		const content = (doc: Doc) =>
			canonical({ ...normalDoc(doc), tabs: doc.tabs.map(({ id, title }) => ({ id, title })) });
		// Edits to what is there: an order or a removal is one person's word on the whole list.
		const edits = EDITS.filter(
			(c) =>
				["widget.update", "widget.setQuery", "widget.removeQuery", "scope.set"].includes(c.type) ||
				(c.type === "ext.set" && c.v === 1),
		);
		for (const a of edits)
			for (const b of edits) {
				const [mine, theirs] = [run([a]), run([b])];
				if (clashesOf(start, mine, theirs).length > 0) continue;
				expect(content(saved(mine, theirs))).toBe(content(saved(theirs, mine)));
			}
	});

	it("both stay when each resizes or moves a tile of their own", () => {
		const board = run([
			{ type: "widget.add", tab: "main", id: "c", widget, at: { x: 4, y: 0, w: 4, h: 3 } },
		]);
		const layoutOf = (doc: Doc) => normalDoc(doc).tabs[0]?.layout;
		const sized = (id: string, to: { x: number; y: number; w: number; h: number }) =>
			run([{ type: "tab.arrange", id: "main", layout: [{ widget: id, ...to }] }], board);
		for (const w of [1, 2, 3])
			for (const x of [4, 5, 6, 7]) {
				const mine = sized("a", { x: 0, y: 0, w, h: 3 });
				const theirs = sized("c", { x, y: 0, w: 5, h: 3 });
				const both = [
					{ widget: "a", x: 0, y: 0, w, h: 3 },
					{ widget: "c", x, y: 0, w: 5, h: 3 },
				];
				expect(layoutOf(run(commandsBetween(board, mine), theirs))).toEqual(both);
				expect(layoutOf(run(commandsBetween(board, theirs), mine))).toEqual(both);
			}
	});

	it("both stay when one swaps two tiles and the other resizes a third", () => {
		const row = (places: readonly (readonly [string, number, number])[]) => ({
			...start,
			widgets: { a: widget, b: widget, c: widget },
			tabs: [
				{
					id: "main",
					title: "Main",
					layout: places.map(([id, x, w]) => ({ widget: id, x, y: 0, w, h: 2 })),
				},
			],
		});
		const was = row([
			["a", 0, 3],
			["b", 3, 3],
			["c", 6, 3],
		]);
		const swapped = row([
			["b", 0, 3],
			["a", 3, 3],
			["c", 6, 3],
		]);
		const resized = row([
			["a", 0, 3],
			["b", 3, 3],
			["c", 6, 5],
		]);
		const both = row([
			["b", 0, 3],
			["a", 3, 3],
			["c", 6, 5],
		]);
		expect(clashesOf(was, swapped, resized)).toEqual([]);
		expect(normalDoc(run(commandsBetween(was, swapped), resized))).toEqual(normalDoc(both));
		expect(normalDoc(run(commandsBetween(was, resized), swapped))).toEqual(normalDoc(both));
	});

	it("clash on a map one of them made something else, or took out", () => {
		const set = (value: unknown) =>
			run([{ type: "widget.update", id: "a", options: { set: { colors: value } } }]);
		const out = run([{ type: "widget.update", id: "a", options: { remove: ["colors"] } }]);
		const added = run([
			{ type: "widget.update", id: "a", options: { in: "colors", set: { c: "pink" } } },
		]);
		const colors = ["widgets", "a", "display", "colors"];
		for (const [mine, theirs] of [
			[set({}), set("auto")],
			[added, set("auto")],
			[out, added],
			[out, set("auto")],
		] as const) {
			expect(clashesOf(start, mine, theirs).map((clash) => clash.at)).toEqual([colors]);
			expect(clashesOf(start, theirs, mine).map((clash) => clash.at)).toEqual([colors]);
		}
	});

	it("name both values where they clash, and either can be kept", () => {
		const mine = run([
			{ type: "widget.update", id: "a", title: "Mine", options: { set: { full: 1 } } },
		]);
		const theirs = run([
			{
				type: "widget.update",
				id: "a",
				title: "Theirs",
				options: { in: "colors", set: { a: "x" } },
			},
		]);
		const clashes = clashesOf(start, mine, theirs);
		expect(clashes).toEqual([
			{
				at: ["widgets", "a", "title"],
				was: "Jobs",
				yours: "Mine",
				theirs: "Theirs",
				widget: { id: "a", title: "Theirs" },
			},
		]);
		const merged = saved(mine, theirs);
		expect(merged.widgets["a"]).toMatchObject({
			title: "Mine",
			display: { colors: { a: "x", b: "blue" }, full: 1 },
		});
		expect(run(takeTheirs(merged, theirs, clashes), merged).widgets["a"]?.title).toBe("Theirs");
	});

	it("take the newer version's value for any clash, and leave the rest of the merge", () => {
		for (const mine of NEAR.slice(0, -1))
			for (const theirs of NEAR.slice(0, -1)) {
				const clashes = clashesOf(start, mine, theirs);
				const merged = saved(mine, theirs);
				const after = run(takeTheirs(merged, theirs, clashes), merged);
				expect(clashesOf(start, after, theirs)).toEqual([]);
			}
	});
});
