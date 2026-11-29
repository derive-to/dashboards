import { describe, expect, it } from "vitest";
import { bindPolicy, type PolicyRule, type Principal } from "../src/index";
import { selectRule } from "../src/policy/match";
import { runBridge, tla } from "./spec";

/**
 * Row-policy binding against its TLA+ model (specs/Policy.tla). The model's theorems ("no
 * rule means no rows", "every row needs a rule that says so", ...) are checked on the rules,
 * policies and principals below, and the TypeScript must bind every policy for every
 * principal as the model does.
 */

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

/** The viewer values a policy filter needs, as Policy.tla's refs. */
function refsOf(node: unknown): { k: string; key: string }[] {
	if (Array.isArray(node)) return node.flatMap((child) => refsOf(child));
	if (typeof node !== "object" || node === null) return [];
	const own = "viewer" in node && typeof node.viewer === "string" ? [ref(node.viewer)] : [];
	return [...own, ...Object.values(node).flatMap((child) => refsOf(child))];
}
function ref(viewer: string) {
	if (viewer.startsWith("attributes."))
		return { k: "attr", key: viewer.slice("attributes.".length) };
	return { k: viewer, key: "" };
}
const some = <T>(x: T | undefined) => (x === undefined ? [] : [x]);

/** A rule as Policy.tla writes it. */
function ruleExpr(r: PolicyRule): string {
	const when = r.when ?? {};
	return tla({
		name: some(r.name),
		channels: some(when.channel === undefined ? undefined : new Set(when.channel)),
		roles: some(when.roles === undefined ? undefined : new Set(when.roles)),
		attr: some(
			when.attribute === undefined
				? undefined
				: { key: when.attribute.key, allowed: new Set(when.attribute.in) },
		),
		allow:
			typeof r.allow === "string"
				? { k: r.allow, needs: new Set() }
				: { k: "filter", needs: new Set(refsOf(r.allow)) },
	});
}

/** A principal as Policy.tla writes it. */
function principalExpr(p: Principal): string {
	const none = { id: "", roles: new Set(), attrs: {}, rule: "" };
	if (p.channel === "user") {
		const attrs = Object.fromEntries(
			Object.entries(p.viewer.attributes ?? {}).map(([k, v]) => [k, new Set(v)]),
		);
		return tla({ k: "user", ...none, id: p.viewer.id, roles: new Set(p.viewer.roles), attrs });
	}
	if (p.channel === "server") return tla({ k: "server", ...none, rule: p.rule });
	return tla({ k: "public_link", ...none });
}

/** `a` every row, `n` no row, or the position of the rule whose filter applies. */
function outcome(rules: readonly PolicyRule[], p: Principal): string {
	const bound = bindPolicy({ rules }, p);
	if (bound === "all") return "a";
	if (bound === "none") return "n";
	return String(selectRule({ rules }, p)?.index);
}

const seq = (items: readonly string[]) => `<<${items.join(", ")}>>`;
const { failed, printed } = runBridge({
	extends: ["Policy"],
	defs: {
		Rules: seq(RULES.map((r) => ruleExpr(r))),
		Policies: seq(POLICIES.map((rules) => seq(rules.map((r) => ruleExpr(r))))),
		Principals: seq(PRINCIPALS.map((p) => principalExpr(p))),
		Rs: "{Rules[i] : i \\in 1..Len(Rules)}",
		P: "{Policies[i] : i \\in 1..Len(Policies)}",
		Ps: "{Principals[i] : i \\in 1..Len(Principals)}",
		"Show(o)": 'IF o.k = "filter" THEN o.rule ELSE o.k',
	},
	theorems: {
		NoRulesNoRows: "NoRulesNoRows(Ps)",
		NoMatchNoRows: "NoMatchNoRows(P, Ps)",
		AllNeedsARule: "AllNeedsARule(P, Ps)",
		NoChannelIsUsersOnly: "NoChannelIsUsersOnly(Rs, Ps)",
		ServerRunsItsNamedRule: "ServerRunsItsNamedRule(Rs, Ps)",
		RoleRuleNeedsAViewer: "RoleRuleNeedsAViewer(Rs, Ps)",
		MissingValueNoRows: "MissingValueNoRows(Rs, Ps)",
		ViewerFilterNoRowsWithoutViewer: "ViewerFilterNoRowsWithoutViewer(Rs, Ps)",
	},
	print: [
		"[i \\in 1..Len(Policies) |-> [j \\in 1..Len(Principals) |-> Show(Bind(Policies[i], Principals[j]))]]",
	],
});
const model = (printed[0]?.match(/"all"|"none"|\d+/gu) ?? [])
	.map((t) => (t === '"all"' ? "a" : t === '"none"' ? "n" : t))
	.join("");

describe("row-policy binding and its model", () => {
	it("keeps every theorem", () => {
		expect(failed).toEqual([]);
	});

	it("agree on 73 policies for 10 principals", () => {
		const ours = POLICIES.flatMap((rules) => PRINCIPALS.map((p) => outcome(rules, p))).join("");
		const at = ours.split("").findIndex((char, i) => char !== model[i]);
		expect({ length: ours.length, firstDifference: at }).toEqual({
			length: model.length,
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
