import { describe, expect, it } from "vitest";
import { TITLE_MOST } from "../src/index";
import { parseCommands } from "../src/schema/commands";

// A title holds at most `TITLE_MOST` characters: a dashboard's, a widget's, a tab's. Every
// command that sets one refuses a longer one at the title's own path, so a field that stops at
// the limit never types a title the server then refuses, and a widget added is held to what a
// widget renamed is.

const main = { kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.count" }] };

/** Each command that sets a title, with the title given. */
const withTitle = (title: string): Record<string, unknown>[] => [
	{ commandId: "c1", type: "meta.set", title },
	{
		commandId: "c2",
		type: "widget.add",
		tab: "main",
		id: "w1",
		widget: { kind: "number", title, queries: { main } },
		at: { x: 0, y: 0, w: 3, h: 2 },
	},
	{ commandId: "c3", type: "widget.update", id: "w1", title },
	{ commandId: "c4", type: "tab.add", id: "t1", title },
	{ commandId: "c5", type: "tab.update", id: "t1", title },
];

const TYPES = withTitle("").map((command) => String(command["type"]));

describe("a title in a command", () => {
	it.each(TYPES.map((type, i) => [type, i] as const))(
		"%s takes one of the most a title holds",
		(_type, i) => {
			expect(parseCommands([withTitle("a".repeat(TITLE_MOST))[i]])).toMatchObject({ ok: true });
		},
	);

	it.each(TYPES.map((type, i) => [type, i] as const))(
		"%s refuses a longer one, at the title",
		(_type, i) => {
			const parsed = parseCommands([withTitle("a".repeat(TITLE_MOST + 1))[i]]);
			expect(parsed).toMatchObject({ ok: false });
			expect(JSON.stringify(parsed)).toContain('"title"]');
		},
	);
});
