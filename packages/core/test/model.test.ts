import { describe, expect, it } from "vitest";
import { defineModel, type Model, ModelError, validateModel } from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

type Loose = Record<string, unknown>;
/** The model as loose data, so a case can delete or replace any part of it. */
type LooseModel = { version: 1; tenant: Loose; sources: { team: Loose; ticket: Loose } };

const issuesOf = (model: LooseModel) => validateModel(model as unknown as Model);

/** A small valid model. Each case below breaks it in exactly one way. */
function base(): LooseModel {
	return {
		version: 1,
		tenant: { keys: ["org"] },
		sources: {
			team: {
				table: "team",
				in: "main",
				key: ["id"],
				tenant: { columns: { org: "org_id" } },
				policy: "all",
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: { name: { kind: "string", column: "name", collation: "ci" } },
			},
			ticket: {
				table: "ticket",
				in: "main",
				key: ["id"],
				tenant: { columns: { org: "org_id" } },
				policy: "all",
				joins: { team: { to: "team", on: [["team_id", "id"]], relationship: "many_to_one" } },
				measures: { count: { kind: "count", merge: "sum" } },
				dimensions: {
					status: { kind: "string", column: "status", collation: "binary" },
					createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				},
			},
		},
	};
}

const exact = { scale: 2, stored: "minor_units" };
const sum = (of: unknown) => ({ m: { kind: "sum", of, numeric: exact, merge: "sum" } });
const col = (name: string) => ({ col: name });
const toMany = { to: "ticket", on: [["id", "team_id"]], relationship: "one_to_many" };
const toOne = { to: "ticket", on: [["lead_id", "id"]], relationship: "many_to_one" };
const manyTerms = Array.from({ length: 16 }, (_, i) => col(`c${i + 1}`)).reduce<unknown>(
	(acc, term) => ({ op: "+", args: [acc, term] }),
	col("c0"),
);

/** [what is broken, how, the issue code it must produce] */
const BROKEN: [string, (m: LooseModel) => unknown, string][] = [
	["no tenant binding", (m) => delete m.sources.ticket.tenant, "TENANT_BINDING_MISSING"],
	[
		"a tenant key with no column",
		(m) => Object.assign(m.tenant, { keys: ["org", "region"] }),
		"TENANT_COLUMN_MISSING",
	],
	[
		"a naive timestamp in an unknown zone",
		(m) =>
			Object.assign(m.sources.ticket, {
				dimensions: {
					closedAt: {
						kind: "time",
						column: "closed_at",
						storage: { timestamp: { zone: "Mars", ambiguous: "later", nonexistent: "exclude" } },
					},
				},
			}),
		"ZONE_UNKNOWN",
	],
	[
		"an unknown policy name",
		(m) => Object.assign(m.sources.ticket, { policy: "owners" }),
		"POLICY_UNKNOWN",
	],
	[
		"a join to an unknown source",
		(m) => Object.assign(m.sources.ticket, { joins: { team: { ...toOne, to: "squad" } } }),
		"JOIN_TARGET_UNKNOWN",
	],
	[
		"a join across connections",
		(m) => Object.assign(m.sources.team, { in: "warehouse" }),
		"JOIN_ACROSS_CONNECTIONS",
	],
	[
		"a via with no such join",
		(m) => Object.assign(m.sources.ticket, { tenant: { via: "owner" } }),
		"VIA_JOIN_UNKNOWN",
	],
	[
		"a via through a join to many rows",
		(m) =>
			Object.assign(m.sources.team, { joins: { tickets: toMany }, policy: { via: "tickets" } }),
		"VIA_NOT_TO_ONE",
	],
	[
		"an open source joined to a restricted one",
		(m) =>
			Object.assign(m.sources.team, {
				policy: { rules: [{ when: { roles: ["admin"] }, allow: "all" }] },
			}),
		"OPEN_POLICY_UNACKNOWLEDGED",
	],
	[
		"a viewer value on a channel with no viewer",
		(m) =>
			Object.assign(m.sources.ticket, {
				policy: {
					rules: [
						{
							when: { channel: "public_link" },
							allow: { column: "owner_id", op: "equals", viewer: "id" },
						},
					],
				},
			}),
		"POLICY_VIEWER_OFF_USER",
	],
	[
		"a grant-table policy",
		(m) => Object.assign(m.sources.ticket, { policy: { rules: [{ allow: { exists: {} } }] } }),
		"POLICY_EXISTS_RESERVED",
	],
	[
		"a viewer value in a model filter",
		(m) =>
			Object.assign(m.sources.ticket, {
				where: { member: "ticket.status", op: "equals", viewer: "id" },
			}),
		"MODEL_FILTER_NOT_BOUND",
	],
	[
		"an unknown member in a model filter",
		(m) =>
			Object.assign(m.sources.ticket, { where: { member: "ticket.state", op: "set", values: [] } }),
		"FILTER_MEMBER_UNKNOWN",
	],
	[
		"a string dimension with no collation",
		(m) =>
			Object.assign(m.sources.ticket, {
				dimensions: { status: { kind: "string", column: "status" } },
			}),
		"COLLATION_MISSING",
	],
	[
		"bucket edges out of order",
		(m) =>
			Object.assign(m.sources.ticket, {
				dimensions: { size: { kind: "bucket", of: "n", edges: [9, 1], labels: ["a", "b", "c"] } },
			}),
		"BUCKET_EDGES",
	],
	[
		"the wrong number of bucket labels",
		(m) =>
			Object.assign(m.sources.ticket, {
				dimensions: { size: { kind: "bucket", of: "n", edges: [1, 9], labels: ["a"] } },
			}),
		"BUCKET_LABELS",
	],
	[
		"a ratio of a missing measure",
		(m) =>
			Object.assign(m.sources.ticket, {
				measures: {
					rate: { kind: "ratio", numerator: "count", denominator: "total", merge: "none" },
				},
			}),
		"RATIO_OPERAND_UNKNOWN",
	],
	[
		"an exact product of two columns",
		(m) =>
			Object.assign(m.sources.ticket, {
				measures: sum({ op: "*", args: [col("price"), col("qty")] }),
			}),
		"EXACT_EXPR_NOT_LINEAR",
	],
	[
		"an exact factor of 2^31",
		(m) =>
			Object.assign(m.sources.ticket, {
				measures: sum({ op: "*", args: [{ lit: 2 ** 31 }, col("a")] }),
			}),
		"EXACT_EXPR_COEFFICIENT",
	],
	[
		"an exact expression of 17 terms",
		(m) => Object.assign(m.sources.ticket, { measures: sum(manyTerms) }),
		"EXACT_EXPR_TERMS",
	],
	["shared dimensions", (m) => Object.assign(m, { dimensions: {} }), "SHARED_DIMENSIONS_RESERVED"],
	[
		"a snapshot measure, until the engines compute the last value per partition",
		(m) =>
			Object.assign(m.sources.ticket, {
				measures: { balance: { ...sum(col("balance")).m, partitionBy: "id" } },
			}),
		"PARTITION_UNSUPPORTED",
	],
	[
		"a row rule's operator that does not exist",
		(m) =>
			Object.assign(m.sources.ticket, {
				policy: { rules: [{ allow: { column: "owner_id", op: "eq", viewer: "id" } }] },
			}),
		"FILTER_OP_UNKNOWN",
	],
	[
		"a model filter's operator that does not exist",
		(m) =>
			Object.assign(m.sources.ticket, {
				where: { member: "ticket.status", op: "is", values: ["open"] },
			}),
		"FILTER_OP_UNKNOWN",
	],
	[
		"a viewer value that does not exist",
		(m) =>
			Object.assign(m.sources.ticket, {
				policy: { rules: [{ allow: { column: "owner_id", op: "equals", viewer: "userId" } }] },
			}),
		"POLICY_VIEWER_REF_INVALID",
	],
];

describe("validateModel", () => {
	it("accepts the base model and the Derive fixture", () => {
		expect(issuesOf(base())).toEqual([]);
		expect(validateModel(deriveModel)).toEqual([]);
	});

	it.each(BROKEN)("refuses %s", (_what, breakIt, code) => {
		const model = base();
		breakIt(model);
		expect(issuesOf(model).map((i) => i.code)).toContain(code);
	});

	it("reports a via loop once, with its path", () => {
		const model = base();
		Object.assign(model.sources.team, { joins: { lead: toOne }, policy: { via: "lead" } });
		Object.assign(model.sources.ticket, { policy: { via: "team" } });
		const loops = issuesOf(model).filter((i) => i.code === "VIA_CYCLE");
		expect(loops.map((i) => i.message)).toEqual([expect.stringMatching(/team -> ticket -> team/u)]);
	});

	it("accepts a filter one join away, a viewer attribute and an exact linear expression", () => {
		const model = base();
		Object.assign(model.sources.ticket, {
			where: { member: "ticket.team.name", op: "equals", values: ["Core"] },
			policy: {
				rules: [{ allow: { column: "region", op: "equals", viewer: "attributes.region" } }],
			},
			measures: sum({ op: "-", args: [{ op: "*", args: [{ lit: 2 }, col("a")] }, col("b")] }),
		});
		expect(issuesOf(model)).toEqual([]);
	});
});

describe("defineModel", () => {
	it("throws one error that lists every issue with its path", () => {
		const model = base();
		delete model.sources.ticket.tenant;
		delete model.sources.ticket.policy;
		const error = (() => {
			try {
				return defineModel(model as unknown as Model);
			} catch (thrown) {
				return thrown;
			}
		})();
		expect(error).toBeInstanceOf(ModelError);
		expect((error as ModelError).issues.map((i) => i.code)).toEqual(
			expect.arrayContaining(["TENANT_BINDING_MISSING"]),
		);
		expect((error as ModelError).message).toContain("sources.ticket.tenant");
	});
});
