/* oxlint-disable no-await-in-loop -- one person's requests, each made after the answer to the one before */
import { describe, expect, it } from "vitest";
import { countOf, type Rules, serverWith, type World } from "./reader-world";

/**
 * Whoever commits a document answers for what it reads, under their access as it is when they
 * commit it: a version restored or copied (its own filter for each source included), a draft
 * published or moved onto a newer version, and a draft's own lock while its author reads it.
 * A draft made while its author was allowed is not a way around a rule made since.
 */

type Who = "staff" | "finance";
let keys = 0;
/** A world whose dashboard nobody else in this file publishes over. */
function worldOf(rules: Rules): World & { id: string } {
	const key = `commit${String(++keys)}`;
	return { ...serverWith({ ...rules, key }), id: `default:${key}` };
}

/** The first rule: staff are allowed until the test takes it away, by the way the host guards. */
const GUARDS: readonly (readonly [string, Rules, (world: World) => void, string])[] = [
	[
		"sensitive",
		{ shape: { sensitiveStatus: true }, sensitive: "finance", staffSensitive: true },
		(world) => {
			world.rules.staffSensitive = false;
		},
		'"task.status" is sensitive.',
	],
	[
		"can, asked on every read",
		{ everyRead: true },
		(world) => {
			world.rules.refuse = ["member:task.status"];
		},
		'You cannot read the member "task.status".',
	],
];

async function draftOf(world: World & { id: string }, who: Who) {
	const started = await world.call("/dashboards/draft/start", who, { dashboardId: world.id });
	const at = { revision: started.body.revision ?? 0 };
	const apply = async (command: Record<string, unknown>) => {
		const reply = await world.call("/dashboards/draft/apply", who, {
			dashboardId: world.id,
			expectedRevision: at.revision,
			commands: [command],
		});
		at.revision = reply.body.draft?.revision ?? at.revision;
		return reply;
	};
	const publish = async (requestId: string) => {
		const preview = await world.call("/dashboards/draft/preview", who, { dashboardId: world.id });
		return world.call("/dashboards/draft/publish", who, {
			dashboardId: world.id,
			expectedRevision: at.revision,
			requestId,
			head: preview.body.head ?? 0,
		});
	};
	return { at, apply, publish };
}

const retitle = (title: string) => ({ commandId: `title-${title}`, type: "meta.set", title });

/** A tile that counts tasks by their status: it reads `task.status`. */
const byStatusAgain = {
	commandId: "add-mine",
	type: "widget.add",
	tab: "main",
	id: "mine",
	widget: {
		kind: "table",
		title: "Mine",
		queries: {
			main: {
				kind: "aggregate",
				source: "task",
				measures: [{ id: "n", measure: "task.count" }],
				dimensions: [{ id: "s", member: "task.status" }],
			},
		},
	},
	at: { x: 6, y: 0, w: 6, h: 4 },
};

const lock = {
	commandId: "lock",
	type: "lock.set",
	entry: {
		id: "onlyDone",
		on: "task",
		filter: { id: "l1", member: "task.status", op: "equals", values: ["done"] },
	},
};

describe.each(GUARDS)(
	"a draft made while its author was allowed, guarded by %s",
	(_guard, rules, revoke, refusal) => {
		it("is not published once they are refused: the refusal names the member, and the draft stays", async () => {
			const world = worldOf(rules);
			const draft = await draftOf(world, "staff");
			expect((await draft.apply(byStatusAgain)).status).toBe(200);
			revoke(world);
			const refused = await draft.publish("p1");
			expect(refused.status).toBe(403);
			expect(refused.body.error?.message).toBe(refusal);
			// Nothing was written: the draft is as it was, and nothing was published.
			const preview = await world.call("/dashboards/draft/preview", "staff", {
				dashboardId: world.id,
			});
			expect(preview.body.revision).toBe(draft.at.revision);
			expect(preview.body.head).toBe(0);
			// Its own tile answers them nothing either.
			const tile = await world.call("/dashboards/tile", "staff", {
				dashboardId: world.id,
				widgetId: "mine",
				draft: true,
			});
			expect(tile.body.error?.message).toBe(refusal);
		});

		it("is published by an author who is still allowed", async () => {
			const world = worldOf(rules);
			const draft = await draftOf(world, "staff");
			await draft.apply(byStatusAgain);
			expect((await draft.publish("p1")).body.version).toBe(1);
		});

		it("is not moved onto a newer version with what they may no longer read, unless that change is dropped", async () => {
			const world = worldOf(rules);
			const theirs = await draftOf(world, "staff");
			await theirs.apply(byStatusAgain);
			// Someone else publishes first, so the draft has a newer version to move onto.
			const others = await draftOf(world, "finance");
			await others.apply(retitle("Newer"));
			expect((await others.publish("f1")).body.version).toBe(1);
			revoke(world);
			const move = { dashboardId: world.id, expectedRevision: theirs.at.revision, head: 1 };
			const refused = await world.call("/dashboards/draft/rebase", "staff", move);
			expect(refused.status).toBe(403);
			expect(refused.body.error?.message).toBe(refusal);
			const dropped = await world.call("/dashboards/draft/rebase", "staff", {
				...move,
				drop: ["add-mine"],
			});
			expect(dropped.status).toBe(200);
		});

		it("does not go on testing rows by a lock they set, once they are refused what it reads", async () => {
			const world = worldOf(rules);
			const draft = await draftOf(world, "staff");
			expect((await draft.apply(lock)).status).toBe(200);
			const read = () =>
				world.call("/dashboards/tile", "staff", {
					dashboardId: world.id,
					widgetId: "byPriority",
					draft: true,
				});
			// Two of the four tasks are done.
			expect((await read()).body.rows?.map((row) => countOf(row[1]))).toEqual([1, 1]);
			revoke(world);
			const refused = await read();
			expect(refused.status).toBe(403);
			expect(refused.body.error?.message).toBe(refusal);
			expect((await draft.publish("p-lock")).body.error?.message).toBe(refusal);
		});

		it("leaves a published lock as it is: a reader is not asked about a dashboard's lock", async () => {
			const world = worldOf(rules);
			const author = await draftOf(world, "finance");
			await author.apply(lock);
			expect((await author.publish("f-lock")).body.version).toBe(1);
			revoke(world);
			const tile = await world.call("/dashboards/tile", "staff", {
				dashboardId: world.id,
				widgetId: "byPriority",
			});
			expect(tile.body.rows?.map((row) => countOf(row[1]))).toEqual([1, 1]);
			// Nor about it in a draft of their own that leaves the lock as published.
			const draft = await draftOf(world, "staff");
			await draft.apply(retitle("Mine"));
			const drafted = await world.call("/dashboards/tile", "staff", {
				dashboardId: world.id,
				widgetId: "byPriority",
				draft: true,
			});
			expect(drafted.body.error).toBeUndefined();
			expect((await draft.publish("s-title")).body.version).toBe(2);
		});
	},
);

const countBy = (member: string, more: object = {}) => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
	dimensions: [{ id: "d", member }],
	...more,
});

/** A widget with two queries: one counts tasks by priority, the other by status. */
const twoQueries = {
	commandId: "add-both",
	type: "widget.add",
	tab: "main",
	id: "both",
	widget: {
		kind: "table",
		title: "Both",
		queries: { main: countBy("task.priority"), other: countBy("task.status") },
	},
	at: { x: 6, y: 4, w: 6, h: 4 },
};

/** The open query of that widget, changed: it still reads nothing of `task.status`. */
const openQueryChanged = {
	commandId: "set-main",
	type: "widget.setQuery",
	id: "both",
	name: "main",
	query: countBy("task.priority", { limit: 5 }),
};

/** The dashboard's written filter on `task.status`, as it is published and under another label. */
const statusFilter = (label: string) => ({
	id: "statusListed",
	label,
	kind: "filter",
	member: "task.status",
	ops: ["equals"],
	values: ["open"],
	multi: false,
});

describe.each(GUARDS)(
	"a draft that changes nothing of what its author may no longer read, guarded by %s",
	(_guard, rules, revoke, refusal) => {
		/** A world where a widget with two queries is published, and staff are then refused the status. */
		const published = async () => {
			const world = worldOf(rules);
			const author = await draftOf(world, "finance");
			await author.apply(twoQueries);
			expect((await author.publish("f-both")).body.version).toBe(1);
			return world;
		};

		it("is published when it changes one query of a widget whose other query reads it", async () => {
			const world = await published();
			revoke(world);
			const draft = await draftOf(world, "staff");
			expect((await draft.apply(openQueryChanged)).status).toBe(200);
			expect((await draft.publish("s-main")).body).toEqual({ dashboardId: world.id, version: 2 });
			// Not vacuous: the query that does read it is still theirs to be refused.
			const again = await draftOf(world, "staff");
			const other = { ...openQueryChanged, name: "other", query: countBy("task.status") };
			expect((await again.apply(other)).body.error?.message).toBe(refusal);
		});

		it("is moved onto a newer version when it changes one query of such a widget", async () => {
			const world = await published();
			revoke(world);
			const theirs = await draftOf(world, "staff");
			await theirs.apply(openQueryChanged);
			const others = await draftOf(world, "finance");
			await others.apply(retitle("Newer"));
			expect((await others.publish("f-newer")).body.version).toBe(2);
			const moved = await world.call("/dashboards/draft/rebase", "staff", {
				dashboardId: world.id,
				expectedRevision: theirs.at.revision,
				head: 2,
			});
			expect(moved.body.error).toBeUndefined();
			expect(moved.status).toBe(200);
		});

		it("is published when it changes only a widget's title and place, or a filter's label", async () => {
			const world = await published();
			const draft = await draftOf(world, "staff");
			// While still allowed: a filter is given another label by taking it out and adding it again.
			await draft.apply({ commandId: "out", type: "control.remove", id: "statusListed" });
			const relabelled = { commandId: "in", type: "control.add", control: statusFilter("State") };
			expect((await draft.apply(relabelled)).status).toBe(200);
			revoke(world);
			await draft.apply({ commandId: "t", type: "widget.update", id: "byStatus", title: "States" });
			const moved = { commandId: "m", type: "widget.move", id: "byStatus", tab: "main" };
			await draft.apply({ ...moved, at: { x: 6, y: 20, w: 6, h: 4 } });
			expect((await draft.publish("s-words")).body).toEqual({ dashboardId: world.id, version: 2 });
		});

		it("is published when it only takes out a widget and a filter that read it", async () => {
			const world = await published();
			revoke(world);
			const draft = await draftOf(world, "staff");
			for (const command of [
				{ commandId: "w1", type: "widget.remove", id: "byStatus" },
				{ commandId: "w2", type: "widget.remove", id: "both" },
				{ commandId: "c1", type: "control.remove", id: "statusListed" },
			])
				expect((await draft.apply(command)).status).toBe(200);
			expect((await draft.publish("s-out")).body).toEqual({ dashboardId: world.id, version: 2 });
		});
	},
);

/**
 * The dashboard's own filter for tasks: only the bugs. It reads `task.kind`, which no tile and
 * no filter control of the dashboard reads, so only this filter stands between an editor and it.
 */
const onlyBugs = { task: { id: "s1", member: "task.kind", op: "equals", values: ["bug"] } };

describe.each([
	[
		"sensitive",
		{ shape: { sensitiveKind: true }, sensitive: "finance" },
		'"task.kind" is sensitive.',
	],
	["can", { refuse: ["member:task.kind"] }, 'You cannot read the member "task.kind".'],
] as const)(
	"a version whose own filter for a source reads a member, guarded by %s",
	(_guard, rules, refusal) => {
		it("is not restored or copied by an editor refused that member", async () => {
			const world = worldOf({ ...rules, bySource: onlyBugs });
			// Two versions, each with the code document's own filter for tasks.
			for (const n of [1, 2]) {
				const draft = await draftOf(world, "finance");
				await draft.apply(retitle(`v${String(n)}`));
				expect((await draft.publish(`f${String(n)}`)).body.version).toBe(n);
			}
			const from = { dashboardId: world.id, version: 1 };
			const copy = (who: Who) =>
				world.call("/dashboards/new", who, {
					title: "Copy",
					requestId: `copy-${who}-${world.id}`,
					from,
				});
			const restore = (who: Who) =>
				world.call("/dashboards/restore", who, {
					...from,
					requestId: `restore-${who}-${world.id}`,
				});
			for (const refused of [await copy("staff"), await restore("staff")]) {
				expect(refused.status).toBe(403);
				expect(refused.body.error?.message).toBe(refusal);
			}
			expect((await copy("finance")).status).toBe(200);
			expect((await restore("finance")).body.version).toBe(3);
		});
	},
);

describe("a filter's own written list", () => {
	it("is served for a field the model has, and to nobody for one it no longer has", async () => {
		const key = `commit${String(++keys)}`;
		const id = `default:${key}`;
		const before = { ...serverWith({ key }), id };
		const listed = { dashboardId: id, controlId: "statusListed" };
		// Published while the model has the field: the stored document keeps the filter and its list.
		const draft = await draftOf(before, "finance");
		await draft.apply(retitle("Stored"));
		expect((await draft.publish("f1")).body.version).toBe(1);
		expect(
			(await before.call("/dashboards/control-values", "finance", listed)).body.values,
		).toEqual(["open"]);
		// The same store, a model without the field.
		const after = serverWith({ key, shape: { withoutStatus: true } });
		const refused = await after.call("/dashboards/control-values", "finance", listed);
		expect(refused.status).toBe(400);
		expect(refused.body.error?.code).toBe("QUERY_INVALID");
		expect(JSON.stringify(refused.body)).not.toContain('"open"');
	});
});
