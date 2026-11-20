import { describe, expect, it } from "vitest";
import {
	type CommandBody,
	canonical,
	closeGaps,
	type Doc,
	diffDocs,
	emptyDoc,
	encodeView,
	layoutGaps,
	reduce,
	reduceAll,
	replay,
	viewFor,
	type Widget,
} from "../src/index";
import { decodeView } from "../src/schema/index";

/**
 * The rules review and publish rest on, checked on every sequence of up to three edits from a
 * small world of commands: the change list is empty exactly when nothing an edit can change
 * changed; a replay applies what applies and reports the rest, and is a plain reduce when all
 * apply; closing gaps is moves the reducer agrees with, never resizes, and leaves no gap.
 */

const widget: Widget = { kind: "number", title: "Jobs", queries: {} };
const start: Doc = {
	...emptyDoc("Board"),
	tabs: [
		{ id: "main", title: "Overview", layout: [] },
		{ id: "more", title: "More", layout: [] },
	],
	controls: [
		{ id: "p", label: "Priority", kind: "filter", member: "t.p", ops: ["equals"], multi: true },
	],
};

const COMMANDS: readonly CommandBody[] = [
	{ type: "widget.add", tab: "main", id: "a", widget, at: { x: 0, y: 0, w: 4, h: 3 } },
	{ type: "widget.add", tab: "main", id: "b", widget, at: { x: 4, y: 0, w: 4, h: 3 } },
	{ type: "widget.add", tab: "main", id: "c", widget, at: { x: 8, y: 0, w: 4, h: 3 } },
	{ type: "widget.remove", id: "a" },
	{ type: "widget.remove", id: "b" },
	{ type: "widget.update", id: "c", title: "Renamed" },
	{ type: "widget.move", id: "c", tab: "more", at: { x: 0, y: 0, w: 4, h: 2 } },
	{ type: "meta.set", title: "Other" },
	{ type: "tab.add", id: "new", title: "New", at: 0 },
	{ type: "tab.update", id: "more", title: "Renamed" },
	{ type: "tab.move", id: "main", to: 1 },
	{ type: "tab.remove", id: "more" },
	{ type: "control.remove", id: "p" },
	// The same id with another definition: the change list must say the filter changed.
	{
		type: "control.add",
		control: {
			id: "p",
			label: "Priority",
			kind: "filter",
			member: "t.p",
			ops: ["in"],
			multi: true,
		},
	},
	{
		type: "lock.set",
		entry: { id: "l", on: "t", filter: { id: "f", member: "t.p", op: "equals", values: ["x"] } },
	},
];

const SEQUENCES: readonly (readonly CommandBody[])[] = [
	[],
	...COMMANDS.map((a) => [a]),
	...COMMANDS.flatMap((a) => COMMANDS.map((b) => [a, b])),
	...COMMANDS.flatMap((a) => COMMANDS.flatMap((b) => COMMANDS.map((c) => [a, b, c]))),
];

/** Applies what applies, skipping refusals, as an editor's session would. */
const run = (commands: readonly CommandBody[], from: Doc = start): Doc =>
	commands.reduce((doc, c) => {
		const outcome = reduce(doc, c);
		return outcome.ok ? outcome.doc : doc;
	}, from);

/** Everything a command can change, for comparing two documents. */
const editable = (d: Doc) =>
	canonical({
		meta: { title: d.meta.title, description: d.meta.description ?? "" },
		tabs: d.tabs,
		widgets: d.widgets,
		controls: d.controls,
		lock: d.scope.lock ?? [],
	});

describe("the change list", () => {
	it("is empty exactly when nothing an edit can change changed", () => {
		for (const sequence of SEQUENCES) {
			const after = run(sequence);
			expect(diffDocs(start, after).length === 0).toBe(editable(start) === editable(after));
			expect(diffDocs(after, after)).toEqual([]);
		}
	});

	it("names every widget that was added, removed or edited, once each", () => {
		// Every document up to two edits away, against every sequence of up to two edits from it.
		const short = SEQUENCES.filter((s) => s.length <= 2);
		for (const base of short) {
			const before = run(base);
			for (const sequence of short) {
				const after = run(sequence, before);
				const changes = diffDocs(before, after);
				const named = (kinds: readonly string[]) =>
					changes.flatMap((c) => (kinds.includes(c.kind) && "widget" in c ? [c.widget] : []));
				const added = Object.keys(after.widgets).filter((w) => !(w in before.widgets));
				const removed = Object.keys(before.widgets).filter((w) => !(w in after.widgets));
				const edited = Object.keys(after.widgets).filter(
					(w) =>
						w in before.widgets &&
						canonical(before.widgets[w] ?? null) !== canonical(after.widgets[w] ?? null),
				);
				expect(named(["widget.added", "widget.removed"]).toSorted()).toEqual(
					[...added, ...removed].toSorted(),
				);
				expect(named(["widget.edited"]).toSorted()).toEqual(edited.toSorted());
			}
		}
		// Every pair of short sequences: seconds of work on a loaded runner, not the default five.
	}, 60_000);
});

describe("a replay on a newer version", () => {
	it("is a plain reduce when every command applies, and reports each one that does not", () => {
		for (const base of SEQUENCES.slice(0, 40)) {
			const head = run(base);
			for (const sequence of SEQUENCES.slice(0, 120)) {
				const recorded = sequence.map((body, i) => ({ commandId: String(i), body }));
				const merged = replay(head, recorded);
				// A batch refuses at the first command a replay reports, so the two agree on when all apply.
				const refused = merged.outcomes.filter((o) => !o.applied).length;
				expect(refused === 0).toBe(reduceAll(head, sequence).ok);
				expect(merged.doc).toEqual(run(sequence, head));
				expect(merged.outcomes.map((o) => o.commandId)).toEqual(recorded.map((r) => r.commandId));
			}
		}
	});
});

describe("closing gaps", () => {
	it("is moves the reducer agrees with, keeps every size, and leaves no gap", () => {
		for (const sequence of SEQUENCES) {
			const doc = run(sequence);
			for (const tab of doc.tabs) {
				const closed = closeGaps(tab.layout);
				const moved = closed.moves.reduce<Doc>((d, m) => {
					const { widget: id, ...at } = m;
					const outcome = reduce(d, { type: "widget.move", id, tab: tab.id, at });
					return outcome.ok ? outcome.doc : d;
				}, doc);
				expect(moved.tabs.find((t) => t.id === tab.id)?.layout).toEqual(closed.layout);
				const size = (l: typeof tab.layout) =>
					Object.fromEntries(l.map((i) => [i.widget, [i.w, i.h]]));
				expect(size(closed.layout)).toEqual(size(tab.layout));
				expect(layoutGaps(closed.layout)).toEqual([]);
				expect(closeGaps(closed.layout).moves).toEqual([]);
			}
		}
	});

	it("keeps every tile on its row, after any set of removals from a two-row board", () => {
		const ids = ["a", "b", "c", "d", "e", "f"];
		const board = ids.map((id, i) => ({
			widget: id,
			x: (i % 3) * 4,
			y: i < 3 ? 0 : 3,
			w: 4,
			h: 3,
		}));
		const full: Doc = {
			...start,
			widgets: Object.fromEntries(ids.map((id) => [id, widget])),
			tabs: [{ id: "main", title: "Overview", layout: board }],
		};
		const row = (l: readonly { widget: string; y: number }[], id: string) =>
			l.find((i) => i.widget === id)?.y ?? -1;
		for (let mask = 0; mask < 64; mask += 1) {
			const gone = ids.filter((_, i) => (mask & (1 << i)) !== 0);
			const doc = run(
				gone.map((id) => ({ type: "widget.remove", id }) as const),
				full,
			);
			const layout = doc.tabs[0]?.layout ?? [];
			const kept = ids.filter((id) => !gone.includes(id));
			// A removal never slides a tile sideways, nor moves one row past another.
			for (const id of kept) {
				expect(layout.find((i) => i.widget === id)?.x).toBe(board.find((i) => i.widget === id)?.x);
				for (const other of kept)
					expect(Math.sign(row(layout, id) - row(layout, other))).toBe(
						Math.sign(row(board, id) - row(board, other)),
					);
			}
			const closed = closeGaps(layout).layout;
			for (const id of kept) expect(row(closed, id)).toBe(row(layout, id));
		}
	});

	it("finds the gap a widget removed from the middle of a row leaves", () => {
		const doc = run(
			[COMMANDS[0], COMMANDS[1], COMMANDS[2], COMMANDS[4]].flatMap((c) => (c ? [c] : [])),
		);
		const layout = doc.tabs[0]?.layout ?? [];
		expect(layoutGaps(layout)).toEqual([{ x: 4, y: 0, w: 4, h: 3, widget: "c" }]);
		expect(closeGaps(layout).layout.find((i) => i.widget === "c")).toMatchObject({ x: 4 });
	});
});

describe("a shared link", () => {
	it("brings back the tab and filters it was made with", () => {
		const view = {
			tab: "more",
			picks: { p: { op: "equals" as const, values: ["high", 2, null] } },
		};
		expect(decodeView(encodeView(view))).toEqual({ view, dropped: [] });
		expect(viewFor(start, view)).toEqual({ view, dropped: [] });
		expect(decodeView(encodeView({ picks: {} }))).toEqual({ view: { picks: {} }, dropped: [] });
	});

	it("leaves out what is not a pick, and what the dashboard does not have, and says which", () => {
		const params: [string, string][] = [
			["dd.tab", "gone"],
			["dd.f.nope", "1"],
			["dd.f.p", "{not json"],
			["dd.f.q", '{"op":"nope","values":[]}'],
			["other", "kept by the host"],
		];
		const read = decodeView(params);
		expect(read).toEqual({
			view: { tab: "gone", picks: { nope: 1 } },
			dropped: ["p", "q"],
		});
		expect(viewFor(start, read.view)).toEqual({ view: { picks: {} }, dropped: ["gone", "nope"] });
		// A pick for a filter the dashboard has, but one the filter does not allow, is named too.
		const misfit = { picks: { p: { op: "contains" as const, values: ["x"] } } };
		expect(viewFor(start, misfit)).toEqual({ view: { picks: {} }, dropped: ["Priority"] });
		expect(viewFor(start, { picks: { p: { op: "equals" as const, values: [] } } }).dropped).toEqual(
			["Priority"],
		);
	});
});
