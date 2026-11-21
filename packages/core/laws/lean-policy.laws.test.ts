import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bindPolicy, type PolicyRule, type Principal } from "../src/index";
import { selectRule } from "../src/policy/match";

/**
 * Differential test of row-policy binding against the Lean model (`lean/Kernel/Policy.lean`,
 * where "no rule means no rows" and "every row needs a rule that says so" are theorems).
 * Line 4 of `lean/table.txt` is the model's answer for 73 policies and 10 principals. The
 * rules and principals below are the same ones, in the same order, as `lean/Table.lean`.
 */
const table = readFileSync(new URL("../../../lean/table.txt", import.meta.url), "utf8")
	.trim()
	.split("\n")[3];

const filter = { column: "c", op: "equals", values: [1] } as const;
const needs = (viewer: "id" | `attributes.${string}`) =>
	({ column: "c", op: "equals", viewer }) as const;

const RULES: readonly PolicyRule[] = [
	{ allow: "all" },
	{ when: { roles: ["owner"] }, allow: needs("id") },
	{ when: { channel: ["public_link"] }, allow: "all" },
	{ name: "nightly", when: { channel: ["server"] }, allow: filter },
	{ when: { attribute: { key: "team", in: ["a"] } }, allow: needs("attributes.team") },
	{ when: { channel: ["user", "public_link"] }, allow: "none" },
	{ when: { roles: ["admin"] }, allow: needs("attributes.region") },
	{ when: { channel: ["server"] }, allow: "all" },
];

const POLICIES: readonly (readonly PolicyRule[])[] = [
	[],
	...RULES.map((rule) => [rule]),
	...RULES.flatMap((a) => RULES.map((b) => [a, b])),
];

const tenant = { org: "o1" };
const user = (
	id: string,
	roles: string[],
	attributes: Record<string, string[]> = {},
): Principal => ({
	channel: "user",
	viewer: { id, tenant, roles, attributes },
});

const PRINCIPALS: readonly Principal[] = [
	user("u1", ["owner"]),
	user("", ["owner"]),
	user("u2", []),
	user("u3", ["admin"]),
	user("u4", ["admin"], { region: ["eu"] }),
	user("u5", [], { team: ["a", "b"] }),
	user("u6", [], { team: ["c"] }),
	{ channel: "public_link", tenant, linkId: "l1" },
	{ channel: "server", tenant, rule: "nightly" },
	{ channel: "server", tenant, rule: "other" },
];

/** `a` every row, `n` no row, or the position of the rule whose filter applies. */
function outcome(rules: readonly PolicyRule[], principal: Principal): string {
	const bound = bindPolicy({ rules }, principal);
	if (bound === "all") return "a";
	if (bound === "none") return "n";
	return String(selectRule({ rules }, principal)?.index);
}

describe("row-policy binding and the Lean model", () => {
	it("agree on 73 policies for 10 principals", () => {
		const ours = POLICIES.flatMap((rules) => PRINCIPALS.map((p) => outcome(rules, p))).join("");
		const at = ours.split("").findIndex((char, i) => char !== table?.[i]);
		expect({ length: ours.length, firstDifference: at }).toEqual({
			length: table?.length,
			firstDifference: -1,
		});
	});

	it("binds a viewer reference to the viewer's own values", () => {
		const bound = bindPolicy(
			{ rules: [RULES[4] as PolicyRule] },
			user("u5", [], { team: ["a", "b"] }),
		);
		expect(bound).toEqual({ column: "c", op: "equals", values: ["a", "b"] });
	});
});
