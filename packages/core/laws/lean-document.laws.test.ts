import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	type CommandBody,
	type Doc,
	emptyDoc,
	lockChanged,
	reduce,
	type Widget,
} from "../src/index";

/**
 * Differential test of the command reducer against the Lean model
 * (`lean/Kernel/Document.lean`, where "only lock commands touch the lock", "no dangling
 * layout" and "no duplicate widgets" are theorems). Line 5 of `lean/table.txt` is the
 * model's document after every sequence of up to three of the commands below.
 */
const table = readFileSync(new URL("../../../lean/table.txt", import.meta.url), "utf8")
	.trim()
	.split("\n")[4]
	?.split(";");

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

function render({ doc, refused }: { doc: Doc; refused: number }): string {
	const layout = doc.tabs[0]?.layout.map((item) => item.widget) ?? [];
	const lock = (doc.scope.lock ?? []).map((entry) => entry.id);
	return [Object.keys(doc.widgets), layout, lock]
		.map((ids) => ids.join(","))
		.concat(doc.meta.title, String(refused))
		.join("|");
}

describe("the command reducer and the Lean model", () => {
	it("agree after every sequence of up to three commands", () => {
		const ours = SEQUENCES.map((sequence) => render(run(sequence)));
		const differs = ours.findIndex((line, i) => line !== table?.[i]);
		expect({ count: ours.length, firstDifference: differs }).toEqual({
			count: table?.length,
			firstDifference: -1,
		});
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
