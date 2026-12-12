import { describe, expect, it } from "vitest";
import { DASHBOARD, declared, serverWith, type World } from "./reader-world";

/**
 * What the host is asked, and what a reader it refuses is told, where the column law
 * (`column-access.laws.test.ts`) and the listing law (`listing.laws.test.ts`) do not say it
 * already: one case for each place the rule is applied.
 */

const tileOf = (world: World, widgetId: string, who: "staff" | "finance" = "staff") =>
	world.call("/dashboards/tile", who, { dashboardId: DASHBOARD, widgetId });

const byTeam = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.ownerTeam" }],
};

describe("a `ref`, where the host asks on every read", () => {
	it.each([
		["the joined source", "source:person", 'You cannot read the source "person".'],
		[
			"a field declared on its label column",
			"member:person.team",
			'You cannot read the member "person.team".',
		],
	])("needs view on %s, as a field named through the join does", async (_what, refuse, message) => {
		const world = serverWith({ everyRead: true, refuse: [refuse] });
		const refused = await tileOf(world, "byTeam");
		expect(refused.status).toBe(403);
		expect(refused.body.error?.message).toBe(message);
		const joined = await world.call("/query/run", "staff", {
			query: { ...byTeam, dimensions: [{ id: "d1", member: "task.owner.team" }] },
		});
		expect(joined.body.error?.message).toBe(message);
	});

	it("answers a reader the host allows both, asking by the ids the model declares", async () => {
		const world = serverWith({ everyRead: true });
		const answered = await tileOf(world, "byTeam");
		expect(answered.body.rows?.map((row) => row[0]).toSorted()).toEqual(["core", "growth"]);
		expect(world.askedOf("source").toSorted()).toEqual(["person", "task"]);
		expect(world.askedOf("member").toSorted()).toEqual([
			"person.team",
			"task.count",
			"task.createdAt",
			"task.ownerTeam",
		]);
	});

	it("is asked about by its own id alone where the host does not ask on every read", async () => {
		const world = serverWith({ refuse: ["source:person", "member:person.team"] });
		const answered = await world.call("/query/run", "staff", { query: byTeam });
		expect(answered.body.error).toBeUndefined();
		expect(world.askedOf("source")).toEqual(["task"]);
		expect(world.askedOf("member").toSorted()).toEqual(["task.count", "task.ownerTeam"]);
	});
});

describe("one request, where the host asks on every read", () => {
	const once = (ids: readonly string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);

	it("asks about each source and member once: the rows behind a free question", async () => {
		const world = serverWith({ everyRead: true });
		const query = { kind: "aggregate", source: "task", measures: byTeam.measures };
		const rows = await world.call("/query/records", "staff", { query });
		expect(rows.body.error).toBeUndefined();
		expect(once(world.askedOf("source"))).toEqual([]);
		expect(once(world.askedOf("member"))).toEqual([]);
	});

	it("asks about each source and member once: a list of a field's values", async () => {
		const world = serverWith({ everyRead: true });
		await world.call("/meta/values", "staff", { member: "task.ownerId" });
		expect(once(world.askedOf("source"))).toEqual([]);
		expect(once(world.askedOf("member"))).toEqual([]);
		// The field, and the name it is shown as, each by its own source's id.
		expect(world.askedOf("member").toSorted()).toEqual(["person.name", "task.ownerId"]);
	});

	it("names the member a list of values is refused for", async () => {
		const world = serverWith({ everyRead: true, refuse: ["member:task.priority"] });
		const list = await world.call("/meta/values", "staff", { member: "task.priority" });
		expect(list.status).toBe(403);
		expect(list.body.error?.message).toBe('You cannot read the member "task.priority".');
	});

	it("is never asked about a field as a body spells it: a joined field is its own source's", async () => {
		const world = serverWith({ refuse: ["member:person.name"] });
		const list = await world.call("/meta/values", "staff", { member: "task.owner.name" });
		expect(list.status).toBe(403);
		expect(list.body.error?.message).toBe('You cannot read the member "person.name".');
		const known = declared(world.model);
		expect(world.askedOf("member").filter((id) => !known.members.has(id))).toEqual([]);
	});
});

describe("/meta", () => {
	it("only identifies a source's default time to viewers who can see the dimension", async () => {
		const allowed = await serverWith({}).call("/meta", "staff");
		const denied = await serverWith({ refuse: ["member:task.createdAt"] }).call("/meta", "staff");
		expect(allowed.body.sources?.find((s) => s.name === "task")).toHaveProperty(
			"defaultTime",
			"task.createdAt",
		);
		expect(denied.body.sources?.find((s) => s.name === "task")).not.toHaveProperty("defaultTime");
	});
	const listed = async (world: World) => {
		const meta = await world.call("/meta", "staff");
		return {
			status: meta.status,
			ids: (meta.body.sources ?? []).flatMap((s) => [
				...s.measures.map((m) => m.id),
				...s.dimensions.map((d) => d.id),
			]),
			sources: (meta.body.sources ?? []).map((s) => s.name),
		};
	};

	it("asks about a source first, and nothing about the members of one the viewer may not read", async () => {
		const world = serverWith({ sensitive: "finance", refuse: ["source:sale"] });
		const meta = await listed(world);
		expect(meta.sources).toEqual(["task", "person"]);
		// `sale.amount` is marked, and never asked about: its source was refused before.
		expect(world.asked.filter((q) => q.id.startsWith("sale."))).toEqual([]);
		expect(world.asked.find((q) => q.id === "sale")?.fn).toBe("can");
	});

	it("still lists every source when the host's function throws for one member, which is withheld", async () => {
		const told: unknown[] = [];
		const failure = new Error("the host's permission service is down");
		const world = serverWith({
			failing: { for: ["member:task.priority"], with: failure },
			onError: (error) => {
				told.push(error);
			},
		});
		const meta = await listed(world);
		expect(meta.status).toBe(200);
		expect(meta.sources).toEqual(["sale", "task", "person"]);
		expect(meta.ids).not.toContain("task.priority");
		expect(meta.ids).toContain("task.status");
		expect(told).toEqual([failure]);
	});

	it("lists no hidden member, and asks the host nothing about one", async () => {
		// Hidden and marked: neither `can` nor `sensitive` is asked about a member never listed.
		const world = serverWith({
			sensitive: "finance",
			shape: { hiddenKind: true, sensitiveKind: true },
		});
		const meta = await listed(world);
		expect(meta.ids).not.toContain("task.kind");
		expect(meta.ids).toContain("task.priority");
		expect(world.asked.filter((q) => q.id === "task.kind")).toEqual([]);
		// Not vacuous: left unhidden, it is asked about, and listed for whoever is allowed it.
		const shown = serverWith({ sensitive: "finance", shape: { sensitiveKind: true } });
		await listed(shown);
		expect(shown.asked.filter((q) => q.id === "task.kind").map((q) => q.fn)).toEqual(["sensitive"]);
	});

	it("still lists the rest when the host's `sensitive` throws: what answers to that mark is withheld, and the host is asked and told once", async () => {
		const told: unknown[] = [];
		const failure = new Error("the host's permission service is down");
		const world = serverWith({
			sensitive: "finance",
			failing: { for: ["sensitive:sale.amount"], with: failure },
			onError: (error) => {
				told.push(error);
			},
		});
		const meta = await listed(world);
		expect(meta.status).toBe(200);
		expect(meta.sources).toEqual(["sale", "task", "person"]);
		// `sale.total` sums the marked column, so it answers to the same mark as `sale.amount`.
		expect(meta.ids).not.toContain("sale.amount");
		expect(meta.ids).not.toContain("sale.total");
		expect(meta.ids).toEqual(expect.arrayContaining(["sale.region", "sale.buyers"]));
		const marks = world.asked.filter((q) => q.fn === "sensitive").map((q) => q.id);
		expect(marks).toEqual(["sale.amount"]);
		expect(told).toEqual([failure]);
	});

	it("withholds a source whose own check throws, and lists the rest", async () => {
		const told: unknown[] = [];
		const world = serverWith({
			failing: { for: ["source:sale"], with: new Error("down") },
			onError: (error) => {
				told.push(error);
			},
		});
		expect((await listed(world)).sources).toEqual(["task", "person"]);
		expect(told.length).toBe(1);
	});
});

/** A draft of the world's dashboard, opened by one person. */
async function draftOf(world: World, who: "staff" | "finance", dashboardId = DASHBOARD) {
	const started = await world.call("/dashboards/draft/start", who, { dashboardId });
	const at = { revision: started.body.revision ?? 0 };
	const apply = async (command: Record<string, unknown>) => {
		const reply = await world.call("/dashboards/draft/apply", who, {
			dashboardId,
			expectedRevision: at.revision,
			commands: [command],
		});
		at.revision = reply.body.draft?.revision ?? at.revision;
		return reply;
	};
	const discard = () =>
		world.call("/dashboards/draft/discard", who, { dashboardId, expectedRevision: at.revision });
	return { at, apply, discard };
}

const control = (id: string, member: string) => ({
	commandId: `add-${id}`,
	type: "control.add",
	control: {
		id,
		label: id,
		kind: "filter",
		member,
		ops: ["equals"],
		values: "lookup",
		multi: false,
	},
});

describe("a filter an edit adds", () => {
	it("is asked about by the member its field's own source declares, and refused with it", async () => {
		const world = serverWith({ refuse: ["member:person.name"] });
		const draft = await draftOf(world, "staff");
		world.asked.length = 0;
		const added = await draft.apply(control("ownerName", "task.owner.name"));
		expect(added.status).toBe(403);
		expect(added.body.error?.message).toBe(
			'A filter on "task.owner.name" needs view on "person.name".',
		);
		const known = declared(world.model);
		expect(world.askedOf("member").filter((id) => !known.members.has(id))).toEqual([]);
		await draft.discard();
	});

	it("needs the name its field is shown as, which its list would show", async () => {
		const world = serverWith({ refuse: ["member:person.name"] });
		const draft = await draftOf(world, "staff");
		const added = await draft.apply(control("owner", "task.ownerId"));
		expect(added.body.error?.message).toBe(
			'A filter on "task.ownerId" needs view on "person.name".',
		);
		await draft.discard();
	});

	it.each([
		["through a join", "task.owner.name"],
		["of that source itself", "person.name"],
	])(
		"needs view on its field's source, as a free question does: a field %s",
		async (_what, member) => {
			// The host refuses the source and allows each of its fields: `everyRead` left out.
			const world = serverWith({ refuse: ["source:person"] });
			const draft = await draftOf(world, "staff");
			const added = await draft.apply(control("owner", member));
			expect(added.status).toBe(403);
			expect(added.body.error?.message).toBe(
				`A filter on "${member}" needs view on the source "person".`,
			);
			await draft.discard();
		},
	);

	it("asks about each source and member once, where the host asks on every read", async () => {
		const world = serverWith({ everyRead: true });
		const draft = await draftOf(world, "staff");
		world.asked.length = 0;
		expect((await draft.apply(control("owner", "task.ownerId"))).status).toBe(200);
		// The field and its source, and the name it is shown as and that name's source.
		expect(world.askedOf("source").toSorted()).toEqual(["person", "task"]);
		expect(world.askedOf("member").toSorted()).toEqual(["person.name", "task.ownerId"]);
		await draft.discard();
	});

	it("says a name is a measure only to an editor who may read that measure", async () => {
		const world = serverWith({ sensitive: "finance" });
		const says = async (who: "staff" | "finance") => {
			const draft = await draftOf(world, who);
			const added = await draft.apply(control("total", "sale.total"));
			await draft.discard();
			return String(added.body.error?.message);
		};
		// `sale.total` sums a sensitive column: a refusal never says what kind of member it is.
		expect(await says("staff")).toBe('"sale.total" is not a field of the model.');
		expect(await says("finance")).toContain('"sale.total" is a measure');
	});
});
