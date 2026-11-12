import { describe, expect, it } from "vitest";
import { defineModel, type Model, ModelError, validateModel } from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

/** A small valid model that each case below breaks in one way. */
function base(): Model {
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
				joins: {
					team: { to: "team", on: [["team_id", "id"]], relationship: "many_to_one" },
				},
				measures: {
					count: { kind: "count", merge: "sum" },
					amount: {
						kind: "sum",
						of: "amount_cents",
						numeric: { scale: 2, stored: "minor_units" },
						merge: "sum",
					},
				},
				dimensions: {
					status: { kind: "string", column: "status", collation: "binary" },
					createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				},
			},
		},
	};
}

function codes(model: Model): string[] {
	return validateModel(model).map((i) => i.code);
}

function withTicket(patch: (ticket: Record<string, unknown>) => void): Model {
	const model = base();
	patch(model.sources.ticket as unknown as Record<string, unknown>);
	return model;
}

describe("validateModel", () => {
	it("accepts the Derive fixture and the base model", () => {
		expect(validateModel(deriveModel)).toEqual([]);
		expect(validateModel(base())).toEqual([]);
	});

	it("requires a tenant binding on every source", () => {
		expect(codes(withTicket((t) => delete t.tenant))).toContain("TENANT_MISSING");
	});

	it("requires a column for every tenant key", () => {
		const model = base();
		(model.tenant as { keys: string[] }).keys = ["org", "region"];
		expect(codes(model)).toContain("TENANT_COLUMN_MISSING");
	});

	it("requires a row policy on every source", () => {
		expect(codes(withTicket((t) => delete t.policy))).toContain("POLICY_MISSING");
	});

	it("refuses a policy name that does not exist", () => {
		expect(codes(withTicket((t) => (t.policy = "owners")))).toContain("POLICY_UNKNOWN");
	});

	it("refuses a join to a source that does not exist", () => {
		const model = withTicket((t) => {
			t.joins = { team: { to: "squad", on: [["team_id", "id"]], relationship: "many_to_one" } };
		});
		expect(codes(model)).toContain("JOIN_TARGET_UNKNOWN");
	});

	it("refuses a join between two connections", () => {
		const model = base();
		(model.sources.team as { in: string }).in = "warehouse";
		expect(codes(model)).toContain("JOIN_ACROSS_CONNECTIONS");
	});

	it("refuses a via that names no join, or a join to many rows", () => {
		expect(codes(withTicket((t) => (t.tenant = { via: "owner" })))).toContain("VIA_JOIN_UNKNOWN");
		const model = base();
		(model.sources.team as { joins?: unknown }).joins = {
			tickets: { to: "ticket", on: [["id", "team_id"]], relationship: "one_to_many" },
		};
		(model.sources.team as { policy: unknown }).policy = { via: "tickets" };
		expect(codes(model)).toContain("VIA_NOT_TO_ONE");
	});

	it("refuses sources that reach each other through via in a loop", () => {
		const model = base();
		(model.sources.team as { joins?: unknown }).joins = {
			lead: { to: "ticket", on: [["lead_ticket_id", "id"]], relationship: "many_to_one" },
		};
		(model.sources.team as { policy: unknown }).policy = { via: "lead" };
		(model.sources.ticket as { policy: unknown }).policy = { via: "team" };
		const issues = validateModel(model).filter((i) => i.code === "VIA_CYCLE");
		expect(issues).toHaveLength(1);
		expect(issues[0]?.message).toMatch(/team -> ticket -> team|ticket -> team -> ticket/);
	});

	it("makes an open source that joins a restricted one say so", () => {
		const model = base();
		(model.sources.team as { policy: unknown }).policy = {
			rules: [{ when: { roles: ["admin"] }, allow: "all" }],
		};
		expect(codes(model)).toContain("OPEN_POLICY_UNACKNOWLEDGED");
		(model.sources.ticket as { acknowledgeOpenPolicy?: true }).acknowledgeOpenPolicy = true;
		expect(codes(model)).not.toContain("OPEN_POLICY_UNACKNOWLEDGED");
	});

	it("refuses a viewer value in a rule for a channel with no viewer", () => {
		const model = base();
		(model.sources.ticket as { policy: unknown }).policy = {
			rules: [
				{
					when: { channel: "public_link" },
					allow: { column: "owner_id", op: "equals", viewer: "id" },
				},
			],
		};
		expect(codes(model)).toContain("POLICY_VIEWER_OFF_USER");
	});

	it("refuses grant-table policies until they are designed", () => {
		const model = base();
		(model.sources.ticket as { policy: unknown }).policy = {
			rules: [{ allow: { exists: { join: "grants" } } }],
		};
		expect(codes(model)).toContain("POLICY_EXISTS_RESERVED");
	});

	it("refuses a viewer value or an unknown member in a model filter", () => {
		expect(
			codes(withTicket((t) => (t.where = { member: "ticket.status", op: "equals", viewer: "id" }))),
		).toContain("MODEL_FILTER_NOT_BOUND");
		expect(
			codes(withTicket((t) => (t.where = { member: "ticket.state", op: "set", values: [] }))),
		).toContain("FILTER_MEMBER_UNKNOWN");
	});

	it("accepts a model filter on a dimension one join away", () => {
		const model = withTicket(
			(t) => (t.where = { member: "ticket.team.name", op: "equals", values: ["Core"] }),
		);
		expect(validateModel(model)).toEqual([]);
	});

	it("requires a collation on a string dimension", () => {
		const model = withTicket((t) => {
			t.dimensions = { status: { kind: "string", column: "status" } };
		});
		expect(codes(model)).toContain("COLLATION_MISSING");
	});

	it("checks bucket edges and labels", () => {
		const model = withTicket((t) => {
			t.dimensions = {
				size: { kind: "bucket", of: "amount_cents", edges: [100, 50], labels: ["a", "b"] },
			};
		});
		expect(codes(model)).toEqual(expect.arrayContaining(["BUCKET_EDGES", "BUCKET_LABELS"]));
	});

	it("checks a ratio's operands and merge rule", () => {
		const model = withTicket((t) => {
			t.measures = {
				count: { kind: "count", merge: "sum" },
				rate: { kind: "ratio", numerator: "count", denominator: "total", merge: "sum" },
			};
		});
		expect(codes(model)).toEqual(expect.arrayContaining(["RATIO_OPERAND_UNKNOWN", "RATIO_MERGE"]));
	});

	it("keeps exact expressions linear, short and small", () => {
		const exact = { scale: 2, stored: "minor_units" } as const;
		const measure = (of: unknown) =>
			withTicket((t) => {
				t.measures = { m: { kind: "sum", of, numeric: exact, merge: "sum" } };
			});
		const col = (name: string) => ({ col: name });
		expect(
			codes(measure({ op: "-", args: [{ op: "*", args: [{ lit: 2 }, col("a")] }, col("b")] })),
		).toEqual([]);
		expect(codes(measure({ op: "*", args: [col("price"), col("quantity")] }))).toContain(
			"EXACT_EXPR_NOT_LINEAR",
		);
		expect(codes(measure({ op: "*", args: [{ lit: 2 ** 31 }, col("a")] }))).toContain(
			"EXACT_EXPR_COEFFICIENT",
		);
		let sum: unknown = col("c0");
		for (let i = 1; i <= 16; i++) sum = { op: "+", args: [sum, col(`c${i}`)] };
		expect(codes(measure(sum))).toContain("EXACT_EXPR_TERMS");
	});

	it("refuses shared dimensions until they are designed", () => {
		const model = base() as Model & { dimensions?: unknown };
		model.dimensions = {};
		expect(codes(model as Model)).toContain("SHARED_DIMENSIONS_RESERVED");
	});
});

describe("defineModel", () => {
	it("throws one error that lists every issue with its path", () => {
		const model = withTicket((t) => {
			delete t.tenant;
			delete t.policy;
		});
		expect(() => defineModel(model)).toThrow(ModelError);
		try {
			defineModel(model);
		} catch (error) {
			const issues = (error as ModelError).issues.map((i) => i.code);
			expect(issues).toEqual(expect.arrayContaining(["TENANT_MISSING", "POLICY_MISSING"]));
			expect((error as ModelError).message).toContain("sources.ticket.tenant");
		}
	});
});
