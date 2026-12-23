import { type Command, type Doc, reduceAll } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { added, type Batch, markedSent, type Outbox, shownWith, stillMeant } from "../src/outbox";
import { doc } from "./fake";

// What holds of the edits a browser keeps, whatever was typed and in whatever order.

const key = fc.constantFrom("a", "b", "c");
const typed = fc.record({
	widget: fc.constantFrom("open", "revenue"),
	set: fc.dictionary(key, fc.integer({ min: 0, max: 9 }), { maxKeys: 2 }),
	remove: fc.uniqueArray(key, { maxLength: 2 }),
	/** What the page keeps beside the widget, changed with it: a batch of two edits. */
	beside: fc.option(fc.dictionary(key, fc.integer({ min: 0, max: 9 }), { maxKeys: 2 })),
	step: fc.constantFrom("typing:1", "typing:2"),
	send: fc.boolean(),
});
type Typed = typeof typed extends fc.Arbitrary<infer T> ? T : never;

const host: Doc = {
	...doc,
	widgets: Object.fromEntries(
		Object.entries(doc.widgets).map(([id, widget]) => [id, { ...widget, kind: "note" }]),
	),
};

const batchOf = (t: Typed, n: number): Batch => {
	const remove = t.remove.filter((k) => !(k in t.set));
	const command: Command = {
		type: "widget.update",
		id: t.widget,
		options: { set: t.set, remove },
		step: t.step,
		commandId: `c${String(n)}`,
	};
	const beside: Command[] =
		t.beside === null
			? []
			: [
					{
						type: "ext.set",
						app: "host",
						v: 1,
						edit: { set: t.beside },
						commandId: `e${String(n)}`,
					},
				];
	return { id: `b${String(n)}`, commands: [command, ...beside], step: t.step };
};

const run = (edits: readonly Typed[]): Outbox =>
	edits.reduce<Outbox>((held, t, n) => {
		const next = added(held, batchOf(t, n));
		const last = next.at(-1);
		return t.send && last !== undefined ? markedSent(next, last.id) : next;
	}, []);

const plain = (edits: readonly Typed[]) =>
	reduceAll(
		host,
		edits.flatMap((t, n) => batchOf(t, n).commands),
	);

const docOf = (outcome: ReturnType<typeof reduceAll>): Doc => {
	if (outcome.ok) return outcome.doc;
	throw new Error(outcome.issue.message);
};
const saved = (edits: readonly Typed[]) => docOf(plain(edits));

type Place = { id: string; option: string };
const PLACES: Place[] = ["open", "revenue"].flatMap((id) =>
	["a", "b", "c"].map((option) => ({ id, option })),
);
const optionAt = (of: Doc, { id, option }: Place) => of.widgets[id]?.display?.[option];
const changedIn = (of: Doc) => PLACES.filter((at) => optionAt(of, at) !== optionAt(host, at));

describe("the edits a browser keeps", () => {
	it("joined or not, say what the edits said one by one", () => {
		fc.assert(
			fc.property(fc.array(typed, { maxLength: 12 }), (edits) => {
				const held = reduceAll(
					host,
					run(edits).flatMap((b) => b.commands),
				);
				expect(held).toEqual(plain(edits));
			}),
		);
	});

	it("are drawn at once as the server will save them", () => {
		fc.assert(
			fc.property(fc.array(typed, { maxLength: 12 }), (edits) => {
				expect(plain(edits)).toMatchObject({ ok: true, doc: shownWith(host, run(edits)) });
			}),
		);
	});

	it("never change a batch on its way, and never name two commands alike", () => {
		fc.assert(
			fc.property(fc.array(typed, { maxLength: 12 }), typed, (edits, next) => {
				const held = run(edits);
				const after = added(held, batchOf(next, 99));
				const sent = held.filter((batch) => batch.sent === true);
				expect(sent.every((batch) => after[held.indexOf(batch)] === batch)).toBe(true);
				const ids = after.flatMap((b) => b.commands.map((c) => c.commandId));
				expect(new Set(ids).size).toBe(ids.length);
			}),
		);
	});

	it("are made again only where nothing they changed was changed meanwhile", () => {
		fc.assert(
			fc.property(typed, typed, (mine, theirs) => {
				const now = saved([theirs]);
				const { commands } = batchOf(mine, 1);
				fc.pre(stillMeant(commands, host, now));
				const both = docOf(reduceAll(now, commands));
				// Everything either changed is as they left it.
				for (const by of [saved([mine]), now])
					expect(changedIn(by).filter((at) => optionAt(both, at) !== optionAt(by, at))).toEqual([]);
			}),
		);
	});
});
