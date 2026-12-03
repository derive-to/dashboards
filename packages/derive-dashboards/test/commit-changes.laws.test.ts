import { type Doc, defineModel, type Resource, type Viewer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { checkCommitted } from "../src/checks";
import type { Runtime } from "../src/execute";

/**
 * The commit law: a publish, and a draft moved onto a newer version, answer for exactly what the
 * draft changes. For an author the host refuses one field:
 *
 * - a draft that reads that field anew (a query that is new or changed, a filter that is new or
 *   changed in what it does, a lock entry or a source filter that is new or changed) is refused,
 *   naming the field;
 * - a draft that changes only what reads nothing more (a title, a display, a place, a filter's
 *   label, another query of the same widget) or that only takes out what read the field (a
 *   widget, a filter, a lock entry, a source filter) is committed: what was published before
 *   them is not theirs to answer for, and nobody is kept from removing what they may not read.
 *
 * Each change of the table is made to one published document, under each way a host guards the
 * field (the sensitive rule; its `can`, asked on every read), and for an author it allows.
 */

const FIELD = "task.status";

const text = (column: string) => ({ kind: "string", column, collation: "binary" }) as const;
const modelOf = (sensitive: boolean) =>
	defineModel({
		version: 1,
		sources: {
			task: {
				table: "task",
				in: "main",
				key: ["id"],
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					status: { ...text("status"), ...(sensitive ? { sensitive: true } : {}) },
					priority: text("priority"),
				},
			},
		},
	});

const count = [{ id: "n", measure: "task.count" }] as const;
const by = (member: string) =>
	({
		kind: "aggregate",
		source: "task",
		measures: count,
		dimensions: [{ id: "d", member }],
	}) as const;
const OPEN = by("task.priority");
const READS = by(FIELD);

const filter = (id: string, member: string) =>
	({
		id,
		label: id,
		kind: "filter",
		member,
		ops: ["equals"],
		values: "lookup",
		multi: false,
	}) as const;
const onlyDone = { id: "f1", member: FIELD, op: "equals", values: ["done"] } as const;
const place = (widget: string, y: number) => ({ widget, x: 0, y, w: 6, h: 4 });

/** What is published: a widget with two queries, one of which reads the field; a tile, a filter, a lock entry and a source filter that read it. */
const PUBLISHED: Doc = {
	specVersion: 1,
	meta: { title: "Work" },
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: [place("both", 0), place("byStatus", 4), place("byPriority", 8)],
		},
	],
	widgets: {
		both: { kind: "table", title: "Both", queries: { main: OPEN, other: READS } },
		byStatus: { kind: "bar", title: "By status", queries: { main: READS } },
		byPriority: { kind: "bar", title: "By priority", queries: { main: OPEN } },
	},
	controls: [filter("status", FIELD), filter("priority", "task.priority")],
	scope: { bySource: { task: onlyDone }, lock: [{ id: "lock", on: "task", filter: onlyDone }] },
};

type Change = (doc: Doc) => Doc;
const widget = (doc: Doc, id: string) => {
	const found = doc.widgets[id];
	if (found === undefined) throw new Error(`The published document has no widget "${id}".`);
	return found;
};
const withWidget = (doc: Doc, id: string, change: Partial<Doc["widgets"][string]>): Doc => ({
	...doc,
	widgets: { ...doc.widgets, [id]: { ...widget(doc, id), ...change } },
});
const withQuery = (doc: Doc, id: string, name: string, query: object): Doc =>
	withWidget(doc, id, { queries: { ...widget(doc, id).queries, [name]: query } } as Partial<
		Doc["widgets"][string]
	>);
const withControls = (doc: Doc, change: (controls: Doc["controls"]) => Doc["controls"]): Doc => ({
	...doc,
	controls: change(doc.controls),
});
const onStatus = (doc: Doc, change: (control: Doc["controls"][number]) => object): Doc =>
	withControls(doc, (controls) =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a filter with one property changed is a filter
		controls.map((c) => (c.id === "status" ? (change(c) as Doc["controls"][number]) : c)),
	);

/** Changes that read nothing of the field anew: none may be refused. */
const READ_NOTHING_NEW: readonly (readonly [string, Change])[] = [
	["nothing at all", (doc) => doc],
	["the dashboard's title", (doc) => ({ ...doc, meta: { title: "Renamed" } })],
	[
		"the other query of a widget one of whose queries reads the field",
		(doc) => withQuery(doc, "both", "main", { ...OPEN, limit: 5 }),
	],
	[
		"the title of a widget that reads the field",
		(doc) => withWidget(doc, "byStatus", { title: "States" }),
	],
	[
		"the kind and display of a widget that reads the field",
		(doc) => withWidget(doc, "byStatus", { kind: "table", display: { density: "compact" } }),
	],
	[
		"the place of a widget that reads the field",
		(doc) => ({
			...doc,
			tabs: [
				{
					id: "main",
					title: "Main",
					layout: [place("byStatus", 0), place("both", 4), place("byPriority", 8)],
				},
			],
		}),
	],
	["the label of a filter on the field", (doc) => onStatus(doc, (c) => ({ ...c, label: "State" }))],
	[
		"a widget that reads the field, taken out",
		(doc) => {
			const { byStatus: _out, ...widgets } = doc.widgets;
			return {
				...doc,
				widgets,
				tabs: [{ id: "main", title: "Main", layout: [place("both", 0), place("byPriority", 4)] }],
			};
		},
	],
	[
		"a query that reads the field, taken out of its widget",
		(doc) => withWidget(doc, "both", { queries: { main: OPEN } }),
	],
	[
		"a filter on the field, taken out",
		(doc) => withControls(doc, (controls) => controls.filter((c) => c.id !== "status")),
	],
	[
		"a lock entry on the field, taken out",
		(doc) => ({ ...doc, scope: { bySource: doc.scope.bySource } }),
	],
	[
		"the dashboard's own filter on the field, taken out",
		(doc) => ({ ...doc, scope: { ...doc.scope, bySource: {} } }),
	],
	[
		"a new widget and a new filter that do not read the field",
		(doc) =>
			withControls(
				{
					...doc,
					widgets: {
						...doc.widgets,
						more: { kind: "bar", title: "More", queries: { main: OPEN } },
					},
				},
				(controls) => [...controls, filter("priority2", "task.priority")],
			),
	],
];

/** Changes that read the field anew: each is the author's to answer for. */
const READ_THE_FIELD: readonly (readonly [string, Change])[] = [
	[
		"a query that reads the field, changed",
		(doc) => withQuery(doc, "both", "other", { ...READS, limit: 5 }),
	],
	[
		"a new query, that reads the field, of a widget",
		(doc) => withQuery(doc, "both", "third", READS),
	],
	["an open query changed to read the field", (doc) => withQuery(doc, "byPriority", "main", READS)],
	[
		"a new widget that reads the field",
		(doc) => ({
			...doc,
			widgets: { ...doc.widgets, more: { kind: "bar", title: "More", queries: { main: READS } } },
		}),
	],
	[
		"a query filtered by the field",
		(doc) => withQuery(doc, "byPriority", "main", { ...OPEN, filters: onlyDone }),
	],
	[
		"a new filter on the field",
		(doc) => withControls(doc, (controls) => [...controls, filter("status2", FIELD)]),
	],
	[
		"a filter on the field, changed in what it does",
		(doc) => onStatus(doc, (c) => ({ ...c, ops: ["equals", "contains"] })),
	],
	[
		"a filter on another field that now also names the field",
		(doc) =>
			withControls(doc, (controls) =>
				controls.map((c) => (c.id === "priority" ? { ...c, also: [FIELD] } : c)),
			),
	],
	[
		"a new lock entry on the field",
		(doc) => ({
			...doc,
			scope: {
				...doc.scope,
				lock: [...(doc.scope.lock ?? []), { id: "lock2", on: "task", filter: onlyDone }],
			},
		}),
	],
	[
		"a lock entry on the field, changed",
		(doc) => ({
			...doc,
			scope: {
				...doc.scope,
				lock: [{ id: "lock", on: "task", filter: { ...onlyDone, values: ["open"] } }],
			},
		}),
	],
	[
		"the dashboard's own filter on the field, changed",
		(doc) => ({
			...doc,
			scope: { ...doc.scope, bySource: { task: { ...onlyDone, values: ["open"] } } },
		}),
	],
];

const AUTHOR: Viewer = { id: "u-author", roles: ["staff"] };

/** The ways a host keeps the field from the author: each a model, and the access that guards it. */
const GUARDS = [
	[
		"the sensitive rule",
		modelOf(true),
		(allowed: boolean) => ({ can: () => true, sensitive: () => allowed }),
		`"${FIELD}" is sensitive.`,
	],
	[
		"its can, asked on every read",
		modelOf(false),
		(allowed: boolean) => ({
			can: (_viewer: Viewer, _verb: string, resource: Resource) =>
				allowed || resource.kind !== "member" || resource.id !== FIELD,
			everyRead: true,
		}),
		`You cannot read the member "${FIELD}".`,
	],
] as const;

const COMMITTED = "committed";

/** What a commit of a document over the published one answers its author: committed, or its refusal. */
async function committing(rt: Runtime, docs: { from: Doc | undefined; to: Doc }): Promise<string> {
	try {
		await checkCommitted(rt, AUTHOR, docs);
		return COMMITTED;
	} catch (error) {
		return String(error instanceof Error ? error.message : error);
	}
}

describe.each(GUARDS)("an author kept from a field by %s", (_guard, model, access, message) => {
	// SAFETY: `checkCommitted` reads `options.model` and `options.access` alone.
	const runtime = (allowed: boolean) =>
		({ options: { model, access: access(allowed) } }) as unknown as Runtime;

	it.each(READ_NOTHING_NEW)("commits a draft that changes %s", async (_what, change) => {
		const docs = { from: PUBLISHED, to: change(PUBLISHED) };
		expect(await committing(runtime(false), docs)).toBe(COMMITTED);
	});

	it.each(READ_THE_FIELD)(
		"does not commit a draft that brings %s, and names the field",
		async (_what, change) => {
			const docs = { from: PUBLISHED, to: change(PUBLISHED) };
			expect(await committing(runtime(false), docs)).toBe(message);
			// Not vacuous: the same draft commits for an author the host allows the field.
			expect(await committing(runtime(true), docs)).toBe(COMMITTED);
		},
	);

	it("answers for everything a document reads when it is committed over nothing", async () => {
		const docs = { from: undefined, to: PUBLISHED };
		expect(await committing(runtime(false), docs)).toBe(message);
		expect(await committing(runtime(true), docs)).toBe(COMMITTED);
	});
});
