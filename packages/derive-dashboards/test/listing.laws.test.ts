import { describe, expect, it } from "vitest";
import { DASHBOARD, declared, type Rules, serverWith } from "./reader-world";

/**
 * A list of a field's values depends on the field and its source, and on nothing else of the
 * host's. The library needs a measure to run a grouped read, and counts the groups by its own
 * row count: so whoever may read a field lists its values whatever their access to any measure
 * of its source, and the names of a field shown as another need of their reader the name's
 * field and its source, never a field the answer does not show.
 *
 * Each law holds for every field of the world the host lets `staff` read, under each way a
 * host can keep measures from them.
 */

/** The ways a host keeps measures from staff. */
const HOSTS: readonly (readonly [string, Rules])[] = [
	// `sale` has no plain count: its first measure is a sum over a sensitive column.
	["marks a column sensitive, and allows nobody", {}],
	["marks a column sensitive, and allows finance", { sensitive: "finance" }],
	["refuses staff every measure, on every read", { everyRead: true, refuseMeasures: true }],
	[
		"refuses staff every measure and the id of the names table, on every read",
		{ everyRead: true, refuseMeasures: true, refuse: ["member:person.id"] },
	],
];

/** Each field of the world that is not sensitive, with the dashboard's filter on it, if any. */
type Field = { member: string; values: readonly unknown[]; control?: string };
const FIELDS: readonly Field[] = [
	{ member: "sale.region", values: ["EU", "US"], control: "region" },
	{ member: "sale.channel", values: ["phone", "web"], control: "channel" },
	{ member: "task.priority", values: ["high", "low"], control: "priority" },
	{ member: "task.status", values: ["done", "open"] },
	{ member: "task.kind", values: ["bug", "chore"] },
	{ member: "person.team", values: ["core", "growth"], control: "team" },
	{ member: "person.name", values: ["Ada", "Bo"] },
	// Through the join from a task to its owner: the same field, named another way.
	{ member: "task.owner.team", values: ["core", "growth"] },
];

/**
 * The tiles grouped by a field shown as another, with the names each shows and the measures of
 * the names' source the tile does not read: the owner of a task, named from the table of
 * people; and the buyer of a sale, named by another field of the sale itself, a source whose
 * first measure is a sum over a sensitive column.
 */
const SHOWN = [
	{
		tile: "byOwner",
		member: "task.ownerId",
		labels: { p1: "Ada", p2: "Bo" },
		measures: ["person.count"],
	},
	{
		tile: "byBuyer",
		member: "sale.buyer",
		labels: { c1: "EU", c2: "US" },
		measures: ["sale.total"],
	},
];

/**
 * A host's rules with every measure a tile of `SHOWN` does not show kept from staff, the way
 * that host keeps measures from them: `sale.total` sums a marked column for every host, and the
 * count of people is marked, or refused by `can` on every read. The measure each tile does show
 * (`task.count`, `sale.buyers`) stays theirs.
 */
function namesMeasuresKept(rules: Rules): Rules {
	const shape = { ...rules.shape, buyerShown: true };
	return rules.everyRead === true
		? {
				...rules,
				shape,
				refuseMeasures: false,
				refuse: [...(rules.refuse ?? []), "member:person.count"],
			}
		: { ...rules, shape: { ...shape, sensitiveHeadcount: true } };
}

/** The source and member a field is declared as, by its own source's id. */
const declaredAs = (member: string) =>
	member === "task.owner.team"
		? { sources: ["person", "task"], member: "person.team" }
		: { sources: [member.split(".")[0] ?? ""], member };

describe.each(HOSTS)("a host that %s", (_what, rules) => {
	it.each(FIELDS)(
		"lists the values of $member to whoever may read it",
		async ({ member, values }) => {
			const world = serverWith(rules);
			const list = await world.call("/meta/values", "staff", { member });
			expect(list.body.error).toBeUndefined();
			expect(list.body.values?.toSorted()).toEqual(values);
		},
	);

	it.each(FIELDS.filter((field) => field.control !== undefined))(
		"lists the values of a dashboard's filter on $member",
		async ({ values, control }) => {
			const world = serverWith(rules);
			const list = await world.call("/dashboards/control-values", "staff", {
				dashboardId: DASHBOARD,
				controlId: control,
			});
			expect(list.body.error).toBeUndefined();
			expect(list.body.values?.toSorted()).toEqual(values);
		},
	);

	it.each(FIELDS)(
		"asks about $member and its source, once each, and nothing else",
		async ({ member }) => {
			const world = serverWith(rules);
			await world.call("/meta/values", "staff", { member });
			const { sources, member: id } = declaredAs(member);
			expect(world.askedOf("source").toSorted()).toEqual(sources);
			expect(world.askedOf("member")).toEqual([id]);
		},
	);

	it.each(SHOWN)(
		"names a field shown as another for a reader kept from every other measure of the names' source: $tile",
		async ({ tile: widgetId, member, labels, measures }) => {
			const world = serverWith(namesMeasuresKept(rules));
			const tile = await world.call("/dashboards/tile", "staff", {
				dashboardId: DASHBOARD,
				widgetId,
			});
			expect(tile.body.error).toBeUndefined();
			expect(tile.body.columns?.find((c) => c.member === member)?.labels).toEqual(labels);
			// The names are counted by the library's own row count: the host is asked about no
			// measure the tile does not show, by `can` or by `sensitive`.
			expect(world.asked.filter((q) => measures.includes(q.id))).toEqual([]);
		},
	);

	it("is asked only about sources and members its model declares", async () => {
		const world = serverWith(rules);
		await Promise.all(FIELDS.map(({ member }) => world.call("/meta/values", "staff", { member })));
		const known = declared(world.model);
		expect(world.askedOf("source").filter((id) => !known.sources.has(id))).toEqual([]);
		expect(world.askedOf("member").filter((id) => !known.members.has(id))).toEqual([]);
	});
});
