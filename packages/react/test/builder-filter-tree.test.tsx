import type { StoredFilter } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import {
	addCondition,
	removeNode,
	replaceCondition,
	setMode,
	storedOf,
	treeOf,
} from "../src/builder/filter-tree";

const status = { member: "task.status", op: "in" as const, values: ["done"] };
const hours = { member: "task.hours", op: "gt" as const, values: [8] };
const high = { member: "task.priority", op: "in" as const, values: ["high", "urgent"] };

describe("the builder's filter tree", () => {
	it("adds conditions at the top under all, and a new group of one under any", () => {
		let f = addCondition(undefined, status);
		f = addCondition(f, high, "new");
		f = addCondition(f, hours, "g1");
		expect(f).toEqual({
			id: "filters",
			all: [
				{ id: "f1", ...status },
				{
					id: "g1",
					any: [
						{ id: "f2", ...high },
						{ id: "f3", ...hours },
					],
				},
			],
		});
	});

	it("says none of a group as not any, and switches the top to any", () => {
		let f = addCondition(addCondition(undefined, status), high, "new");
		f = setMode(f, "none", "g1");
		f = setMode(f, "any");
		expect(f).toEqual({
			id: "filters",
			any: [
				{ id: "f1", ...status },
				{ id: "g1", not: { id: "g1-any", any: [{ id: "f2", ...high }] } },
			],
		});
		expect(treeOf(f).children[1]).toMatchObject({ kind: "group", mode: "none" });
	});

	it("changes a condition's test where it stands, at the top or in a group, under a new id of its own", () => {
		let f = addCondition(undefined, status);
		f = addCondition(f, high, "new");
		f = addCondition(f, hours);
		const top = replaceCondition(f, "f1", { ...status, values: ["todo"] });
		expect(top).toEqual({
			id: "filters",
			all: [
				{ id: "f4", ...status, values: ["todo"] },
				{ id: "g1", any: [{ id: "f2", ...high }] },
				{ id: "f3", ...hours },
			],
		});
		const grouped = replaceCondition(f, "f2", { ...high, op: "notIn" });
		expect(treeOf(grouped).children[1]).toEqual({
			kind: "group",
			id: "g1",
			mode: "any",
			conditions: [{ id: "f4", ...high, op: "notIn" }],
		});
		// A filter without that condition is the same filter.
		expect(replaceCondition(f, "nowhere", hours)).toBe(f);
	});

	it("drops a group with its last condition, and the filter with its last part", () => {
		let f = addCondition(addCondition(undefined, status), high, "new");
		f = removeNode(f, "f2");
		expect(f).toEqual({ id: "filters", all: [{ id: "f1", ...status }] });
		expect(removeNode(f, "f1")).toBeUndefined();
	});

	it("keeps what it cannot edit exactly as written, through other edits", () => {
		const viewer: StoredFilter = {
			id: "mine",
			member: "task.assignee.id",
			op: "equals",
			viewer: "id",
		};
		const deep: StoredFilter = { id: "deep", any: [{ id: "x", all: [{ id: "y", ...status }] }] };
		const f: StoredFilter = { id: "filters", all: [viewer, deep] };
		expect(treeOf(f).children.map((c) => c.kind)).toEqual(["kept", "kept"]);
		const edited = removeNode(addCondition(f, hours), "f1");
		expect(edited).toEqual(f);
	});

	it("opens a top set in code like its own: by its parts, in its own mode, keeping its meaning", () => {
		const f: StoredFilter = {
			id: "own",
			any: [
				{ id: "a", ...status },
				{ id: "b", ...high },
			],
		};
		const tree = treeOf(f);
		expect(tree.mode).toBe("any");
		expect(tree.children.map((c) => c.kind)).toEqual(["condition", "condition"]);
		expect(storedOf(tree)).toEqual({ id: "filters", any: f.any });
	});

	it("opens a top set in code by its parts when they are not all conditions, so a condition beside a kept part stays editable", () => {
		const kept: StoredFilter = { id: "deep", all: [{ id: "x", all: [{ id: "y", ...hours }] }] };
		const f: StoredFilter = { id: "own", all: [kept, { id: "a", ...status }] };
		const tree = treeOf(f);
		expect(tree.mode).toBe("all");
		expect(tree.children.map((c) => c.kind)).toEqual(["kept", "condition"]);
		// Written back, it is the same parts under the builder's own top.
		expect(storedOf(tree)).toEqual({ id: "filters", all: [kept, { id: "a", ...status }] });
	});
});
