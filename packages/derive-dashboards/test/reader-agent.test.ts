import { describe, expect, it } from "vitest";
import { dashboardTools } from "../src/mcp/index";
import { type Rules, serverWith } from "./reader-world";

/**
 * An agent's tools say "you may not read this" and "there is no such thing" apart, as the HTTP
 * endpoints do: a member the viewer may not read is refused as FORBIDDEN, naming it, however
 * the agent names it; a name that is no member is refused with the names that would work. A
 * refusal no other input would fix is not followed by advice to fix the input.
 */

const FIX = "Fix the input and call again";

/** What the agent's question tool answers a question about some members, as staff. */
async function asked(rules: Rules, op: "ask" | "rows", query: Record<string, unknown>) {
	const world = serverWith(rules);
	const [tool] = dashboardTools(world.dash);
	const result = await tool?.run({ op, query }, world.viewers["staff"] ?? { id: "nobody" });
	return result?.content[0]?.text ?? "";
}

const sales = (measure: string, more: Record<string, unknown> = {}) => ({
	source: "sale",
	measures: [{ measure }],
	...more,
});
const tasks = (more: Record<string, unknown>) => ({
	source: "task",
	measures: [{ measure: "task.count" }],
	...more,
});

describe("a member the viewer may not read, asked of the agent's tools", () => {
	it.each([
		[
			"a sensitive measure, by its id",
			{},
			sales("sale.total"),
			'FORBIDDEN: "sale.total" is sensitive.',
		],
		[
			"a sensitive measure, by its short name",
			{},
			sales("total"),
			'FORBIDDEN: "sale.total" is sensitive.',
		],
		[
			"a sensitive field, grouped by",
			{},
			sales("sale.buyers", { dimensions: [{ member: "sale.amount" }] }),
			'FORBIDDEN: "sale.amount" is sensitive.',
		],
		[
			"a sensitive field, filtered by",
			{},
			sales("sale.buyers", { filters: { member: "amount", op: "gt", values: [1] } }),
			'FORBIDDEN: "sale.amount" is sensitive.',
		],
		[
			"a field the host's can refuses",
			{ refuse: ["member:task.priority"] },
			tasks({ dimensions: [{ member: "task.priority" }] }),
			'FORBIDDEN: You cannot read the member "task.priority".',
		],
		[
			"a field reached through a join",
			{ refuse: ["member:person.team"] },
			tasks({ dimensions: [{ member: "task.owner.team" }] }),
			'FORBIDDEN: You cannot read the member "person.team".',
		],
	] as const)(
		"is refused as FORBIDDEN, naming it, with no advice to fix the input: %s",
		async (_what, rules, query, refusal) => {
			const [answered, listed] = await Promise.all([
				asked(rules, "ask", query),
				asked(rules, "rows", query),
			]);
			expect(answered).toBe(refusal);
			expect(listed).toBe(refusal);
		},
	);
});

describe("a name that is no member, asked of the agent's tools", () => {
	it.each([
		[
			"an id the source does not have",
			sales("sale.nothingHere"),
			'There is no measure "sale.nothingHere".',
		],
		["a short name it does not have", sales("nothingHere"), 'There is no measure "nothingHere".'],
		["a label it does not have", sales("Total revenue"), 'There is no measure "Total revenue".'],
		[
			"a field it does not have",
			sales("sale.buyers", { dimensions: [{ member: "sale.nowhere" }] }),
			'There is no field "sale.nowhere".',
		],
	])(
		"is refused with the names that would work, and how to fix it: %s",
		async (_what, query, says) => {
			const text = await asked({}, "ask", query);
			expect(text.startsWith(`QUERY_INVALID: ${says} Use one of: `)).toBe(true);
			// The names offered are the viewer's own catalogue: never a member kept from them.
			expect(text).not.toContain("sale.total");
			expect(text).toContain(FIX);
		},
	);

	it("still answers a member named by id, short name or label", async () => {
		const answers = await Promise.all(
			["sale.buyers", "buyers", "Buyers"].map((measure) => asked({}, "ask", sales(measure))),
		);
		for (const answer of answers) expect(answer).toContain("| 2 |");
	});
});

const COUNT = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
};

/**
 * A link to the first owner's tasks, drawn by somebody the host allows, and what the agent's
 * tool answers each person who asks the rows behind it.
 */
async function rowsBehindAnOwner(rules: Rules) {
	const world = serverWith(rules);
	const origin = { kind: "query", query: COUNT };
	const run = await world.call("/query/run", "finance", { query: COUNT });
	const state = { origin, entry: "m1", execution: run.body.drill?.execution, path: [] };
	const owners = await world.call("/query/drill", "finance", {
		state: { ...state, view: { by: "breakdown", member: "task.owner.name" } },
	});
	const drill = {
		...state,
		path: [`${owners.body.view?.drill?.answer ?? ""}#0`],
		view: { by: "items" },
	};
	const [tool] = dashboardTools(world.dash);
	const rows = async (who: "staff" | "finance") => {
		const result = await tool?.run({ op: "rows", drill }, world.viewers[who] ?? { id: "nobody" });
		return result?.content[0]?.text ?? "";
	};
	return { allowed: await rows("finance"), refused: await rows("staff") };
}

describe("the rows behind a mark, asked of the agent's tools for a person refused a joined source", () => {
	it("come without a step on a field of that source, and without a column that shows its names", async () => {
		// The host refuses staff the source and allows each of its fields: `everyRead` left out.
		const { allowed, refused } = await rowsBehindAnOwner({
			refuse: ["source:person"],
			shape: { prefer: ["owner.name"], records: { columns: ["priority", "ownerId"] } },
		});
		// Not vacuous: for a person the host allows, the link opens on that owner's two tasks.
		expect(allowed).toMatch(/^2 rows behind .*: Ada/u);
		expect(allowed).toContain("Owner");
		expect(refused).toMatch(/^4 rows behind the tile/u);
		expect(refused).not.toMatch(/Ada|Bo\b|Owner/u);
	});
});
