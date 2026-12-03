/* oxlint-disable no-await-in-loop -- one editor's requests, each made after the answer to the one before */
import { describe, expect, it } from "vitest";
import { DASHBOARD, serverWith, type World } from "./reader-world";

/**
 * The filter law: a filter is added to a draft by exactly the editors a free question grouped
 * by its field answers. Nobody builds on what they may not read, and a filter reads what a
 * question grouped by its field reads: the field's source, the field by the id that source
 * declares it under, the name it is shown as and that name's source, and, where the host asks
 * on every read, what a `ref` reads through its join.
 *
 * The free question itself is the oracle (`/query/run`), for every field of the world a filter
 * can be on, under each source and member a host can refuse one editor, one at a time, with
 * and without `access.everyRead`.
 */

/** Each field a filter can be on: its own source's, through a join, shown as another, a `ref`. */
const FIELDS = [
	"task.status",
	"task.priority",
	"task.owner.name",
	"task.owner.team",
	"task.ownerId",
	"task.ownerTeam",
	"person.name",
	"person.team",
	"sale.region",
];

/**
 * What a host refuses its staff, one thing at a time, and whether that stops a filter on any
 * field of the world: `person.id` is read by none of them.
 */
const REFUSALS: readonly (readonly [refuse: string | undefined, stops: boolean])[] = [
	[undefined, false],
	["source:task", true],
	["source:person", true],
	["source:sale", true],
	["member:task.status", true],
	["member:task.ownerId", true],
	["member:task.ownerTeam", true],
	["member:person.name", true],
	["member:person.team", true],
	["member:person.id", false],
	["member:sale.region", true],
];

const CASES = [false, true].flatMap((everyRead) =>
	REFUSALS.map(([refuse, stops]) => ({ refuse, stops, everyRead })),
);

const filterOn = (member: string, at: number) => ({
	commandId: `add-${String(at)}`,
	type: "control.add",
	control: {
		id: `law${String(at)}`,
		label: member,
		kind: "filter",
		member,
		ops: ["equals"],
		values: "lookup",
		multi: false,
	},
});

/** A count of a field's source, grouped by the field: the free question a filter on it stands for. */
function groupedBy(member: string) {
	const [source = ""] = member.split(".");
	// A sale has no plain count: its count of different buyers answers to everyone.
	const measure = source === "sale" ? "sale.buyers" : `${source}.count`;
	return {
		kind: "aggregate",
		source,
		measures: [{ id: "m1", measure }],
		dimensions: [{ id: "d1", member }],
	};
}

/**
 * For each field: whether the editor adds a filter on it to a draft, and whether a free question
 * grouped by it answers them.
 */
async function tried(world: World) {
	const started = await world.call("/dashboards/draft/start", "staff", { dashboardId: DASHBOARD });
	let revision = started.body.revision ?? 0;
	const added: Record<string, boolean> = {};
	const answered: Record<string, boolean> = {};
	for (const [at, member] of FIELDS.entries()) {
		const reply = await world.call("/dashboards/draft/apply", "staff", {
			dashboardId: DASHBOARD,
			expectedRevision: revision,
			commands: [filterOn(member, at)],
		});
		revision = reply.body.draft?.revision ?? revision;
		added[member] = reply.status === 200;
		const run = await world.call("/query/run", "staff", { query: groupedBy(member) });
		answered[member] = run.status === 200;
	}
	await world.call("/dashboards/draft/discard", "staff", {
		dashboardId: DASHBOARD,
		expectedRevision: revision,
	});
	return { added, answered };
}

/** A world whose host refuses its staff one thing, or nothing. */
const worldOf = (at: { refuse: string | undefined; everyRead: boolean }) =>
	serverWith({
		everyRead: at.everyRead,
		...(at.refuse === undefined ? {} : { refuse: [at.refuse] }),
	});

describe.each(CASES)("an editor refused $refuse, everyRead $everyRead", (at) => {
	it("adds a filter on a field exactly where a free question grouped by it answers them", async () => {
		const { added, answered } = await tried(worldOf(at));
		expect(added).toEqual(answered);
		// Not vacuous: with nothing refused every field takes a filter, and a refusal stops one.
		expect(Object.values(added).includes(false)).toBe(at.stops);
	});
});
