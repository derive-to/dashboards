import type { Op, Primitive, StoredFilter } from "@derive-to/dashboards-core";

/**
 * A widget's filter as the builder edits it: rows matching all (or any) of the top's children.
 * A child is a condition, a group of conditions matching all, any or none of them, or a part the
 * builder cannot edit (a viewer value, deeper nesting), which it keeps as written.
 */
type Mode = "all" | "any";
export type GroupMode = Mode | "none";
export type Condition = { id: string; member: string; op: Op; values: readonly Primitive[] };
export type Child =
	| { kind: "condition"; node: Condition }
	| { kind: "group"; id: string; mode: GroupMode; conditions: Condition[] }
	| { kind: "kept"; node: StoredFilter };
export type Tree = { mode: Mode; children: Child[] };

const TOP = "filters";

const conditionOf = (node: StoredFilter): Condition | undefined =>
	"values" in node
		? { id: node.id, member: node.member, op: node.op, values: node.values }
		: undefined;

/** Conditions only, or undefined when any part is not one. */
function conditionsOf(nodes: readonly StoredFilter[]): Condition[] | undefined {
	const out = nodes.map((n) => conditionOf(n));
	return out.every((c): c is Condition => c !== undefined) ? out : undefined;
}

/** A group's conditions and how it matches them, or undefined when it is not one the builder edits. */
function groupParts(
	node: StoredFilter,
): { mode: GroupMode; list: readonly StoredFilter[] } | undefined {
	if ("all" in node) return { mode: "all", list: node.all };
	if ("any" in node) return { mode: "any", list: node.any };
	if ("not" in node && "any" in node.not) return { mode: "none", list: node.not.any };
	return undefined;
}

function childOf(node: StoredFilter): Child {
	const leaf = conditionOf(node);
	if (leaf !== undefined) return { kind: "condition", node: leaf };
	const parts = groupParts(node);
	const conditions = parts === undefined ? undefined : conditionsOf(parts.list);
	if (parts === undefined || conditions === undefined || conditions.length === 0)
		return { kind: "kept", node };
	return { kind: "group", id: node.id, mode: parts.mode, conditions };
}

/** The tree of a stored filter: its top `all` or `any`, or the one node under an implied all. */
export function treeOf(filter: StoredFilter | undefined): Tree {
	if (filter === undefined) return { mode: "all", children: [] };
	if ("all" in filter && filter.id === TOP)
		return { mode: "all", children: filter.all.map((n) => childOf(n)) };
	if ("any" in filter && filter.id === TOP)
		return { mode: "any", children: filter.any.map((n) => childOf(n)) };
	// A top written elsewhere (in code, by a host) that matches all or any of its parts is a top
	// like the builder's own: it opens by its parts, never as a group of one inside a top.
	const parts = groupParts(filter);
	if (parts !== undefined && parts.mode !== "none")
		return { mode: parts.mode, children: parts.list.map((n) => childOf(n)) };
	return { mode: "all", children: [childOf(filter)] };
}

const leafNode = (c: Condition): StoredFilter => ({
	id: c.id,
	member: c.member,
	op: c.op,
	values: [...c.values],
});

function nodeOf(child: Child): StoredFilter {
	if (child.kind === "condition") return leafNode(child.node);
	if (child.kind === "kept") return child.node;
	const leaves = child.conditions.map(leafNode);
	if (child.mode === "none") return { id: child.id, not: { id: `${child.id}-any`, any: leaves } };
	return child.mode === "all" ? { id: child.id, all: leaves } : { id: child.id, any: leaves };
}

/** The stored filter of a tree; none when it has no children. Empty groups are dropped. */
export function storedOf(tree: Tree): StoredFilter | undefined {
	const children = tree.children.filter((c) => c.kind !== "group" || c.conditions.length > 0);
	if (children.length === 0) return undefined;
	const nodes = children.map((c) => nodeOf(c));
	return tree.mode === "all" ? { id: TOP, all: nodes } : { id: TOP, any: nodes };
}

function ids(node: StoredFilter, out: Set<string>): Set<string> {
	out.add(node.id);
	const kids =
		"all" in node ? node.all : "any" in node ? node.any : "not" in node ? [node.not] : [];
	for (const k of kids) ids(k, out);
	return out;
}

/** An id no node of the filter has: f1, f2, … (or g1, … for a group). */
function freeId(filter: StoredFilter | undefined, prefix: "f" | "g"): string {
	const taken = filter === undefined ? new Set<string>() : ids(filter, new Set());
	let n = 1;
	while (taken.has(`${prefix}${String(n)}`) || taken.has(`${prefix}${String(n)}-any`)) n += 1;
	return `${prefix}${String(n)}`;
}

/** Adds a condition at the top, to a group, or (with `group: "new"`) as a new group of one. */
export function addCondition(
	filter: StoredFilter | undefined,
	condition: Omit<Condition, "id">,
	group?: string,
): StoredFilter | undefined {
	const tree = treeOf(filter);
	const node = { ...condition, id: freeId(filter, "f") };
	if (group === "new") {
		const id = freeId(filter, "g");
		return storedOf({
			...tree,
			children: [...tree.children, { kind: "group", id, mode: "any", conditions: [node] }],
		});
	}
	if (group === undefined)
		return storedOf({ ...tree, children: [...tree.children, { kind: "condition", node }] });
	const children = tree.children.map((c) =>
		c.kind === "group" && c.id === group ? { ...c, conditions: [...c.conditions, node] } : c,
	);
	return storedOf({ ...tree, children });
}

/**
 * Adds a condition that every row must also pass, whatever the filter's parts match by: a top
 * that matches any of its parts becomes one part of a top that matches all, beside the new
 * condition, so the condition narrows the filter and never widens it.
 */
export function narrowed(
	filter: StoredFilter | undefined,
	condition: Omit<Condition, "id">,
): StoredFilter | undefined {
	const tree = treeOf(filter);
	if (filter === undefined || tree.mode === "all" || tree.children.length < 2)
		return addCondition(
			filter === undefined ? undefined : storedOf({ ...tree, mode: "all" }),
			condition,
		);
	const before = { ...filter, id: freeId(filter, "g") };
	const node = { ...condition, id: freeId(filter, "f") };
	return { id: TOP, all: [before, node] };
}

/**
 * A condition with another test, where it stands: at the top or in its group. It takes a new id
 * of the builder's own, as one taken out and added again does: a condition a person changed is
 * theirs, and whoever tells a filter's parts apart by id reads it so (Explore's Save to tile
 * leaves out the parts that came from the dashboard, by theirs, and must write this one). A
 * filter without that condition is the same filter.
 */
export function replaceCondition(
	filter: StoredFilter | undefined,
	id: string,
	condition: Omit<Condition, "id">,
): StoredFilter | undefined {
	const tree = treeOf(filter);
	const changed = { ...condition, id: freeId(filter, "f") };
	const swap = (c: Condition): Condition => (c.id === id ? changed : c);
	const held = (c: Child) =>
		(c.kind === "condition" && c.node.id === id) ||
		(c.kind === "group" && c.conditions.some((k) => k.id === id));
	if (!tree.children.some(held)) return filter;
	const children = tree.children.map((c): Child => {
		if (c.kind === "condition") return { ...c, node: swap(c.node) };
		return c.kind === "group" ? { ...c, conditions: c.conditions.map(swap) } : c;
	});
	return storedOf({ ...tree, children });
}

/** Removes a condition, a group or a kept part, wherever it is. */
export function removeNode(filter: StoredFilter | undefined, id: string): StoredFilter | undefined {
	const tree = treeOf(filter);
	const children = tree.children.flatMap((c): Child[] => {
		if (c.kind === "condition") return c.node.id === id ? [] : [c];
		if (c.kind === "kept") return c.node.id === id ? [] : [c];
		if (c.id === id) return [];
		return [{ ...c, conditions: c.conditions.filter((k) => k.id !== id) }];
	});
	return storedOf({ ...tree, children });
}

/** Sets how the top matches its children, or how one group matches its conditions. */
export function setMode(
	filter: StoredFilter | undefined,
	mode: GroupMode,
	group?: string,
): StoredFilter | undefined {
	const tree = treeOf(filter);
	if (group === undefined) return mode === "none" ? filter : storedOf({ ...tree, mode });
	const children = tree.children.map((c) =>
		c.kind === "group" && c.id === group ? { ...c, mode } : c,
	);
	return storedOf({ ...tree, children });
}
