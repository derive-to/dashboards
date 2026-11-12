import { describe, expect, it } from "vitest";
import { isBound, type Op, type StoredFilter, stripIds } from "../src/index";
import { evaluateLeaf } from "../src/oracle/index";

describe("evaluateLeaf: the truth table", () => {
	it("is false for every positive operator on null", () => {
		const positive: [Op, unknown[]][] = [
			["equals", ["a"]],
			["in", ["a", "b"]],
			["contains", ["a"]],
			["startsWith", ["a"]],
			["gt", [1]],
			["gte", [1]],
			["lt", [1]],
			["lte", [1]],
			["between", [1, 2]],
		];
		for (const [op, values] of positive) {
			expect(evaluateLeaf(null, op, values as never), op).toBe(false);
			expect(evaluateLeaf(undefined, op, values as never), op).toBe(false);
		}
	});

	it("is true for every negative operator on null", () => {
		expect(evaluateLeaf(null, "notEquals", ["a"])).toBe(true);
		expect(evaluateLeaf(null, "notIn", ["a", "b"])).toBe(true);
		expect(evaluateLeaf(null, "notContains", ["a"])).toBe(true);
	});

	it("makes each negative operator exactly NOT of its positive", () => {
		const cases: [unknown, Op, Op, unknown[]][] = [
			["a", "equals", "notEquals", ["a"]],
			["b", "equals", "notEquals", ["a"]],
			["a", "in", "notIn", ["a", "b"]],
			["c", "in", "notIn", ["a", "b"]],
			["abc", "contains", "notContains", ["b"]],
			["abc", "contains", "notContains", ["x"]],
			[null, "equals", "notEquals", ["a"]],
		];
		for (const [value, pos, neg, values] of cases) {
			expect(evaluateLeaf(value as never, neg, values as never)).toBe(
				!evaluateLeaf(value as never, pos, values as never),
			);
		}
	});

	it("treats an empty list as no match", () => {
		expect(evaluateLeaf("a", "in", [])).toBe(false);
		expect(evaluateLeaf("a", "notIn", [])).toBe(true);
		expect(evaluateLeaf(null, "in", [])).toBe(false);
		expect(evaluateLeaf(null, "notIn", [])).toBe(true);
	});

	it("never matches null against a null in the list", () => {
		expect(evaluateLeaf(null, "in", [null])).toBe(false);
		expect(evaluateLeaf("a", "in", [null, "a"])).toBe(true);
		expect(evaluateLeaf("a", "equals", [null])).toBe(false);
	});

	it("includes both ends of between", () => {
		expect(evaluateLeaf(1, "between", [1, 3])).toBe(true);
		expect(evaluateLeaf(3, "between", [1, 3])).toBe(true);
		expect(evaluateLeaf(4, "between", [1, 3])).toBe(false);
		expect(evaluateLeaf(0, "between", [1, 3])).toBe(false);
	});

	it("tests null only with set and notSet", () => {
		expect(evaluateLeaf(null, "set", [])).toBe(false);
		expect(evaluateLeaf(null, "notSet", [])).toBe(true);
		expect(evaluateLeaf("", "set", [])).toBe(true);
		expect(evaluateLeaf(0, "notSet", [])).toBe(false);
	});

	it("compares numbers by value and strings by code point", () => {
		expect(evaluateLeaf(10, "gt", [9])).toBe(true);
		expect(evaluateLeaf("10", "gt", ["9"])).toBe(false);
		expect(evaluateLeaf("Z", "lt", ["a"])).toBe(true);
		expect(evaluateLeaf("\u{1F600}", "gt", ["￿"])).toBe(true);
	});

	it("does not compare across types", () => {
		expect(evaluateLeaf(1, "equals", ["1"])).toBe(false);
		expect(evaluateLeaf("1", "gt", [0])).toBe(false);
		expect(evaluateLeaf(1, "notEquals", ["1"])).toBe(true);
	});

	it("folds case only for ci", () => {
		expect(evaluateLeaf("Open", "equals", ["open"])).toBe(false);
		expect(evaluateLeaf("Open", "equals", ["open"], "ci")).toBe(true);
		expect(evaluateLeaf("Open ticket", "contains", ["TICK"], "ci")).toBe(true);
		expect(evaluateLeaf("Open ticket", "startsWith", ["open"], "ci")).toBe(true);
		expect(evaluateLeaf("Open", "notEquals", ["open"], "ci")).toBe(false);
	});
});

describe("filter trees", () => {
	const stored: StoredFilter = {
		id: "n1",
		all: [
			{ id: "n2", member: "ticket.status", op: "equals", values: ["open"] },
			{
				id: "n3",
				not: { id: "n4", member: "ticket.owner", op: "equals", viewer: "id" },
			},
			{
				id: "n5",
				some: {
					join: "comments",
					where: { id: "n6", member: "comment.state", op: "in", values: ["open"] },
				},
			},
		],
	};

	it("drops every id and keeps the shape", () => {
		expect(stripIds(stored)).toEqual({
			all: [
				{ member: "ticket.status", op: "equals", values: ["open"] },
				{ not: { member: "ticket.owner", op: "equals", viewer: "id" } },
				{
					some: {
						join: "comments",
						where: { member: "comment.state", op: "in", values: ["open"] },
					},
				},
			],
		});
	});

	it("knows a filter is bound only when no viewer or variable leaf is left", () => {
		expect(isBound(stripIds(stored))).toBe(false);
		expect(isBound({ any: [{ member: "a.b", op: "set", values: [] }] })).toBe(true);
		expect(isBound({ not: { member: "a.b", op: "equals", variable: "team" } })).toBe(false);
	});
});
