import { describe, expect, it } from "vitest";
import { type Model, validateModel } from "../src/index";

/** The rows behind a tile are shown to everyone who sees the tile, so a records column never hides. */
const OWNER_SHOWN = { columns: ["owner"], order: [] };
const model = (
	dimension: Record<string, unknown>,
	records: Record<string, unknown> = OWNER_SHOWN,
) =>
	({
		version: 1,
		tenant: { keys: ["org"] },
		sources: {
			ticket: {
				table: "ticket",
				in: "main",
				key: ["id"],
				tenant: { columns: { org: "org_id" } },
				policy: "all",
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					owner: { kind: "string", column: "owner", collation: "binary", ...dimension },
					status: { kind: "string", column: "status", collation: "binary" },
				},
				records,
			},
		},
	}) as unknown as Model;

describe("a records column", () => {
	it.each([
		["sensitive", { sensitive: true }],
		["hidden", { hidden: true }],
	])("is never %s", (_what, flag) => {
		expect(validateModel(model(flag)).map((i) => i.code)).toEqual(["RECORD_COLUMN_SENSITIVE"]);
	});

	it.each([
		["sensitive", { sensitive: true }],
		["hidden", { hidden: true }],
	])("never orders the records when %s, as the order would show its ranking", (_what, flag) => {
		const byOwner = { columns: ["status"], order: [["owner", "desc"]] };
		expect(validateModel(model(flag, byOwner)).map((i) => i.code)).toEqual([
			"RECORD_COLUMN_SENSITIVE",
		]);
	});

	it("is any other dimension", () => {
		expect(validateModel(model({}))).toEqual([]);
	});
});

/** The model's one source, as a plain record of its parts. */
function ticketOf(base: Model): Record<string, Record<string, unknown>> {
	const ticket = base.sources["ticket"];
	if (ticket === undefined) throw new Error("The model has a ticket source.");
	return ticket as unknown as Record<string, Record<string, unknown>>;
}

/** The same source with more members of one kind, and the records as given. */
function withMembers(
	owner: Record<string, unknown>,
	added: { kind: "dimensions" | "measures"; members: Record<string, unknown> },
	records: Record<string, unknown>,
): Model {
	const base = model(owner, records);
	const ticket = ticketOf(base);
	const members = { ...ticket[added.kind], ...added.members };
	return { ...base, sources: { ticket: { ...ticket, [added.kind]: members } } } as unknown as Model;
}

/** The same source with one more dimension, and the records naming it. */
const withField = (
	owner: Record<string, unknown>,
	field: Record<string, unknown>,
	records: Record<string, unknown>,
) => withMembers(owner, { kind: "dimensions", members: { other: field } }, records);

describe("a dimension that reads a sensitive member's column", () => {
	const SECOND = { kind: "string", column: "owner", collation: "ci" };
	const EXPR = {
		kind: "expr",
		expr: { fn: "coalesce", args: [{ col: "owner" }, { lit: "nobody" }] },
		type: "string",
	};
	const BAND = { kind: "bucket", of: "owner", edges: [1], labels: ["low", "high"] };
	it.each([
		["a second field on the column", SECOND],
		["an expression over it", EXPR],
		["a bucket of it", BAND],
	])("is sensitive too, so never a records column: %s", (_what, field) => {
		const issues = validateModel(
			withField({ sensitive: true }, field, { columns: ["other"], order: [] }),
		);
		expect(issues.map((i) => i.code)).toEqual(["RECORD_COLUMN_SENSITIVE"]);
		expect(issues[0]?.message).toBe(
			'"other" reads a column that the sensitive "ticket.owner" reads, so it is sensitive too, so the records cannot show or be ordered by it: they are shown to everyone who sees the tile.',
		);
	});

	it("never orders the records, nor titles them", () => {
		const ordered = withField({ sensitive: true }, SECOND, {
			columns: ["status"],
			order: [["other", "asc"]],
		});
		expect(validateModel(ordered).map((i) => i.code)).toEqual(["RECORD_COLUMN_SENSITIVE"]);
		const titled = withField({ sensitive: true }, SECOND, { columns: ["status"], title: "other" });
		expect(validateModel(titled).map((i) => i.code)).toEqual(["HINT_INVALID"]);
	});

	it("is an ordinary column while no member of its column is marked", () => {
		expect(validateModel(withField({}, SECOND, { columns: ["other"], order: [] }))).toEqual([]);
	});
});

describe("a member's name", () => {
	it.each([
		["dimensions", { dd_value_count: { kind: "string", column: "x", collation: "binary" } }],
		["measures", { dd_rows: { kind: "count", merge: "sum" } }],
	] as const)("never starts as a drill's own fields do: %s", (kind, members) => {
		const named = withMembers({}, { kind, members }, { columns: ["status"], order: [] });
		const issues = validateModel(named);
		expect(issues.map((i) => i.code)).toEqual(["NAME_INVALID"]);
		expect(issues[0]?.message).toContain('starts with "dd_", which the library keeps');
	});
});

/** Tickets and the people they belong to: a ticket names its owner through a join. */
const joinedModel = (ticket: Record<string, unknown>) =>
	({
		version: 1,
		sources: {
			ticket: {
				table: "ticket",
				in: "main",
				key: ["id"],
				joins: { owner: { to: "person", on: [["owner_id", "id"]], relationship: "many_to_one" } },
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					status: { kind: "string", column: "status", collation: "binary" },
					...ticket,
				},
			},
			person: {
				table: "person",
				in: "main",
				key: ["id"],
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
				records: { columns: ["name"], order: [["name", "asc"]], title: "name" },
				drill: { prefer: ["name"] },
			},
		},
	}) as unknown as Model;

describe("a mark on a field that reads another source", () => {
	it.each([
		[
			"a field shown as the joined name",
			{
				ownerId: {
					kind: "string",
					column: "owner_id",
					collation: "binary",
					shownAs: "owner.name",
					sensitive: true,
				},
			},
		],
		[
			"a ref to the joined name",
			{ ownerName: { kind: "ref", join: "owner", label: "name", sensitive: true } },
		],
	])(
		"stays on its own source, so the other source's model check still passes: %s",
		(_what, marked) => {
			expect(validateModel(joinedModel(marked))).toEqual([]);
		},
	);

	it("is still refused as a records column of its own source", () => {
		const marked = { ownerName: { kind: "ref", join: "owner", label: "name", sensitive: true } };
		const base = joinedModel(marked);
		const ticket = { ...base.sources["ticket"], records: { columns: ["ownerName"], order: [] } };
		const issues = validateModel({ ...base, sources: { ...base.sources, ticket } } as Model);
		expect(issues.map((i) => i.code)).toEqual(["RECORD_COLUMN_SENSITIVE"]);
	});
});
