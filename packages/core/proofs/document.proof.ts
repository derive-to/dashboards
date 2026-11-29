import { describe, expect, it } from "vitest";
import {
	type CommandBody,
	type Doc,
	emptyDoc,
	lockChanged,
	reduce,
	type Widget,
} from "../src/index";
import { runBridge, tla } from "./spec";

/**
 * The command reducer against its TLA+ model (specs/Document.tla, where "only lock commands
 * touch the lock", "no dangling layout" and "no duplicate widgets" are checked on every
 * reachable document; see models.proof.ts). Here the TypeScript must leave the model's
 * document after every sequence of up to three of the commands below.
 */
const widget: Widget = { kind: "number", title: "Jobs", queries: {} };
const at = { x: 0, y: 0, w: 4, h: 3 };
const lockEntry = {
	id: "x",
	on: "job",
	filter: { id: "f", member: "job.status", op: "equals", values: ["done"] },
} as const;

const COMMANDS: readonly CommandBody[] = [
	{ type: "widget.add", tab: "main", id: "a", widget, at },
	{ type: "widget.add", tab: "main", id: "b", widget, at },
	{ type: "widget.remove", id: "a" },
	{ type: "widget.remove", id: "b" },
	{ type: "lock.set", entry: lockEntry },
	{ type: "lock.remove", id: "x" },
	{ type: "meta.set", title: "" },
	{ type: "meta.set", title: "T" },
];

const SEQUENCES: readonly (readonly CommandBody[])[] = [
	[],
	...COMMANDS.map((a) => [a]),
	...COMMANDS.flatMap((a) => COMMANDS.map((b) => [a, b])),
	...COMMANDS.flatMap((a) => COMMANDS.flatMap((b) => COMMANDS.map((c) => [a, b, c]))),
];

/** Applies each command; a refused one leaves the document unchanged. */
function run(commands: readonly CommandBody[]): { doc: Doc; refused: number } {
	return commands.reduce(
		(state, command) => {
			const outcome = reduce(state.doc, command);
			return outcome.ok
				? { doc: outcome.doc, refused: state.refused }
				: { doc: state.doc, refused: state.refused + 1 };
		},
		{ doc: emptyDoc("Untitled"), refused: 0 },
	);
}

/** The document as the model prints it: widgets, layout, lock, title, refused count. */
function render({ doc, refused }: { doc: Doc; refused: number }): unknown[] {
	const layout = doc.tabs[0]?.layout.map((item) => item.widget) ?? [];
	const lock = (doc.scope.lock ?? []).map((entry) => entry.id);
	return [Object.keys(doc.widgets), layout, lock, doc.meta.title, refused];
}

/** A command as Document.tla writes it. */
function commandExpr(c: CommandBody): string {
	if (c.type === "widget.add" || c.type === "widget.remove")
		return `Cmd(${tla(c.type)}, ${tla(c.id)}, "")`;
	if (c.type === "lock.set") return `Cmd("lock.set", ${tla(c.entry.id)}, "")`;
	if (c.type === "lock.remove") return `Cmd("lock.remove", ${tla(c.id)}, "")`;
	if (c.type === "meta.set") return `Cmd("meta.set", "", ${tla(c.title ?? "")})`;
	throw new Error(`not in the model: ${c.type}`);
}

const { printed } = runBridge({
	extends: ["Document"],
	defs: {
		Seqs: `<<${SEQUENCES.map((cs) => `<<${cs.map((c) => commandExpr(c)).join(", ")}>>`).join(",\n")}>>`,
		"Shown(r)": "<<r[1].widgets, r[1].layout, r[1].lock, r[1].title, r[2]>>",
	},
	theorems: {},
	print: ["[i \\in 1..Len(Seqs) |-> Shown(Run(Seqs[i]))]"],
	config: 'CONSTANTS WidgetIds = {"a", "b"} LockIds = {"x"} Titles = {"", "T"}\nSPECIFICATION Spec',
});
const model = (printed[0] ?? "").replaceAll(/\s+/gu, " ");

describe("the command reducer and its model", () => {
	it("agree after every sequence of up to three commands", () => {
		const ours = tla(SEQUENCES.map((sequence) => render(run(sequence)))).replaceAll(/\s+/gu, " ");
		expect(ours).toBe(model);
	});

	it("flag a lock change only for lock commands", () => {
		for (const sequence of SEQUENCES) {
			const before = run(sequence).doc;
			for (const command of COMMANDS) {
				const outcome = reduce(before, command);
				const changed = outcome.ok && lockChanged(before, outcome.doc);
				const isLock = command.type === "lock.set" || command.type === "lock.remove";
				expect(changed && !isLock).toBe(false);
			}
		}
	});

	it("never change the document they were given", () => {
		const before = emptyDoc("Untitled");
		const copy = structuredClone(before);
		for (const command of COMMANDS) reduce(before, command);
		expect(before).toEqual(copy);
	});
});
