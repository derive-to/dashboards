import { describe, expect, it } from "vitest";
import { ENTRIES, type Entry, IDS, idOf, MARKS, marksOf, modelOf } from "../laws/fields-world";
import { memberReads } from "../src/model/reads";
import { sensitiveOwners } from "../src/model/sensitive";
import { runBridge, tla } from "./spec";

/**
 * The rule of `sensitive` against its TLA+ model (specs/Fields.tla). The model's theorems are
 * checked on every case of the world below, and the TypeScript must give the model's answer on
 * every one of the same cases: which columns each kind of member reads, shows and marks
 * (`reads.ts`), and which marked members each member answers to (`sensitive.ts`).
 *
 * The world (`laws/fields-world.ts`) is one model of every way a member can read a column, with
 * every choice of none, one or two of its members marked `sensitive`. What each member reads
 * and shows is written there by hand, so the spec is given the columns independently of the
 * code it checks.
 */

/** A column of the world (`source/column`) as Fields.tla writes one. */
function column(written: string) {
	const [source = "", name = ""] = written.split("/");
	return { source, column: name };
}
const columns = (written: readonly string[]) => tla(new Set(written.map((c) => column(c))));

/** One member as Fields.tla writes it, in a world that marks `marked`. */
const member = (entry: Entry, marked: ReadonlySet<string>) =>
	`[id |-> ${tla(idOf(entry))}, source |-> ${tla(entry.source)}, marked |-> ${tla(marked.has(idOf(entry)))}, reads |-> ${columns(entry.reads)}, shows |-> ${columns(entry.shows)}, marks |-> ${columns(marksOf(entry))}]`;

const seq = (items: readonly string[]) => `<<${items.join(", ")}>>`;

const { failed, printed } = runBridge({
	extends: ["Fields"],
	defs: {
		Models: seq(MARKS.map((marked) => seq(ENTRIES.map((entry) => member(entry, marked))))),
		"SetOf(s)": "{s[i] : i \\in 1..Len(s)}",
		W: "{SetOf(Models[w]) : w \\in 1..Len(Models)}",
	},
	theorems: {
		NoColumnEscapes: "NoColumnEscapes(W)",
		MarkedAnswersToItself: "MarkedAnswersToItself(W)",
		OnlyRefusesMore: "OnlyRefusesMore(W)",
		CountsStayOpen: "CountsStayOpen(W)",
		AllowedEverythingReadsEverything: "AllowedEverythingReadsEverything(W)",
		AllowingOnlyOpens: "AllowingOnlyOpens(W)",
		OwnersAreMarked: "OwnersAreMarked(W)",
		MarksStayHome: "MarksStayHome(W)",
		NoMarkCrosses: "NoMarkCrosses(W)",
		ColumnOwnersAreOwners: "ColumnOwnersAreOwners(W)",
	},
	print: [
		"[w \\in 1..Len(Models) |-> [i \\in 1..Len(Models[w]) |-> [j \\in 1..Len(Models[w]) |-> Models[w][j].id \\in Owners(SetOf(Models[w]), Models[w][i])]]]",
	],
});
const [owners] = printed;

const bits = (line: string | undefined) =>
	(line ?? "").match(/TRUE|FALSE/gu)?.map((b) => b === "TRUE") ?? [];

describe("the sensitive rule's model", () => {
	it("keeps every theorem on the world", () => {
		expect(failed).toEqual([]);
	});

	it("reports a theorem that does not hold: the checker is not a rubber stamp", () => {
		// The rule the library had: only a member's own mark refuses it. A second field on a
		// marked member's column then escapes.
		const check = runBridge({
			extends: ["Fields"],
			defs: {
				M: `{${ENTRIES.map((entry) => member(entry, new Set(["s.plain"]))).join(", ")}}`,
				"ByName(allowed, m)": "m.marked => m.id \\in allowed",
			},
			theorems: {
				MarkAlone: "\\A m \\in M : ByName({}, m) => m.shows \\cap Kept(M, {}) = {}",
				ColumnRule: "\\A m \\in M : MayRead(M, {}, m) => m.shows \\cap Kept(M, {}) = {}",
			},
			print: [],
		});
		expect(check.failed).toEqual(["MarkAlone"]);
	});

	it("reports a mark that crosses to another source: a ref that marked its label would", () => {
		// The rule this replaced: a marked member made every column it reads sensitive, so a
		// marked ref made the joined source's label sensitive.
		const crossing = ENTRIES.map(
			(entry) =>
				`[id |-> ${tla(idOf(entry))}, source |-> ${tla(entry.source)}, marked |-> ${tla(idOf(entry) === "s.joined")}, reads |-> ${columns(entry.reads)}, shows |-> ${columns(entry.shows)}, marks |-> ${columns(entry.reads)}]`,
		);
		const check = runBridge({
			extends: ["Fields"],
			defs: { W: `{{${crossing.join(", ")}}}` },
			theorems: { MarksStayHome: "MarksStayHome(W)", NoMarkCrosses: "NoMarkCrosses(W)" },
			print: [],
		});
		expect(check.failed).toEqual(["MarksStayHome", "NoMarkCrosses"]);
	});
});

describe("the TypeScript and the model agree", () => {
	it("on what each kind of member reads, shows and marks", () => {
		const read = memberReads(modelOf(new Set()));
		const written = (list: readonly { source: string; column: string }[]) =>
			[...new Set(list.map((c) => `${c.source}/${c.column}`))].toSorted();
		const ours = Object.fromEntries(
			read.map((m) => [
				m.id,
				{ reads: written(m.reads), shows: written(m.shows), marks: written(m.marks) },
			]),
		);
		const theirs = Object.fromEntries(
			ENTRIES.map((entry) => [
				idOf(entry),
				{
					reads: [...entry.reads].toSorted(),
					shows: [...entry.shows].toSorted(),
					marks: [...marksOf(entry)].toSorted(),
				},
			]),
		);
		expect(ours).toEqual(theirs);
	});

	it(`on which marked members each member answers to: ${String(MARKS.length)} models of ${String(ENTRIES.length)} members`, () => {
		const cases = MARKS.flatMap((marked) => {
			const model = modelOf(marked);
			return ENTRIES.flatMap((entry) => {
				const answersTo = sensitiveOwners(model, entry.source, entry.name);
				return IDS.map((id) => ({
					marked: [...marked],
					member: idOf(entry),
					id,
					ours: answersTo.includes(id),
				}));
			});
		});
		const model = bits(owners);
		expect(model.length).toBe(cases.length);
		const at = cases.findIndex((c, i) => c.ours !== model[i]);
		expect(at === -1 ? "agree" : cases[at]).toBe("agree");
	});
});
