import { describe, expect, it } from "vitest";
import { LINK, MEMBER, OWNER } from "../conformance/helpers";
import { planAccess } from "../src/engine/access";
import { assertPlan, type PlanContext } from "../src/engine/assert";
import type { AccessPlan, AccessTerm } from "../src/engine/plan";
import type { BoundFilter } from "../src/index";
import { deriveModel } from "./fixtures/derive-model";

const lock = {
	on: "agent",
	filter: { member: "agent.name", op: "equals", values: ["Writer"] } as BoundFilter,
};
const onJob = {
	on: "job",
	filter: { member: "job.status", op: "in", values: ["done"] } as BoundFilter,
};
const ctx: PlanContext = { principal: OWNER, expectedLocks: [lock, onJob], expectedRequired: [] };
const plan = planAccess(
	{ model: deriveModel, principal: OWNER, locks: [lock, onJob], required: [] },
	"job",
);
const USED = ["job", "agent", "artifact", "version"];

const check =
	(p: AccessPlan, c: PlanContext = ctx) =>
	() => {
		assertPlan(p, deriveModel, c, USED);
	};

function withTerms(
	source: string,
	edit: (terms: readonly AccessTerm[]) => AccessTerm[],
): AccessPlan {
	const ref = plan.refs[source];
	if (ref === undefined) throw new Error(`no ${source}`);
	return { ...plan, refs: { ...plan.refs, [source]: { ...ref, terms: edit(ref.terms) } } };
}

const without = (kind: AccessTerm["kind"]) => (terms: readonly AccessTerm[]) =>
	terms.filter((t) => t.kind !== kind);

describe("assertPlan", () => {
	it("passes the plan the planner built", () => {
		expect(check(plan)).not.toThrow();
	});

	const mutants: [string, AccessPlan][] = [
		["the job's tenant deleted", withTerms("job", without("tenant"))],
		[
			"the job's tenant value changed",
			withTerms("job", (terms) =>
				terms.map((t) => (t.kind === "tenant" ? { ...t, value: "o2" } : t)),
			),
		],
		["the job's policy deleted", withTerms("job", without("policy"))],
		[
			"the job's policy weakened to all",
			withTerms("job", (terms) =>
				terms.map((t) => (t.kind === "policy" ? { ...t, rule: "all" } : t)),
			),
		],
		["the artifact's where deleted", withTerms("artifact", without("filter"))],
		["a version's tenant via deleted", withTerms("version", without("tenant_via"))],
		["a version's policy via deleted", withTerms("version", without("policy_via"))],
		[
			"the lock on the fact deleted",
			withTerms("job", (terms) =>
				terms.filter((t) => !(t.kind === "filter" && t.origin === "lock")),
			),
		],
		["the lock on the agent deleted from its relation", withTerms("agent", without("filter"))],
		["the L2 guard deleted", { ...plan, guards: [] }],
		[
			"the L2 guard weakened",
			{
				...plan,
				guards: plan.guards.map((g) => ({ ...g, filter: { any: [g.filter, { all: [] }] } })),
			},
		],
	];

	it.each(mutants)("refuses a plan with %s", (_name, mutant) => {
		expect(check(mutant)).toThrow(expect.objectContaining({ code: "PLAN_ASSERTION" }));
	});

	it("refuses an owner's plan run for a member or a public link", () => {
		for (const principal of [MEMBER, LINK]) {
			expect(check(plan, { ...ctx, principal })).toThrow(
				expect.objectContaining({ code: "PLAN_ASSERTION" }),
			);
		}
	});

	it("refuses a plan that skipped a lock the store expects", () => {
		const extra = {
			on: "job",
			filter: { member: "job.kind", op: "equals", values: ["run"] } as BoundFilter,
		};
		expect(check(plan, { ...ctx, expectedLocks: [...ctx.expectedLocks, extra] })).toThrow(
			expect.objectContaining({ code: "PLAN_ASSERTION" }),
		);
	});
});
