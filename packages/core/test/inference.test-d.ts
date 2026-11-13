import { assertType, describe, expectTypeOf, it } from "vitest";
import type { DimensionId, MeasureId, MemberId, SourceNameOf, TypedQuery } from "../src/index";
import { defineModel } from "../src/index";
import type { deriveModel } from "./fixtures/derive-model";

type M = typeof deriveModel;

describe("member ids are inferred from the model literal", () => {
	it("knows the sources", () => {
		expectTypeOf<SourceNameOf<M>>().toEqualTypeOf<
			"artifact" | "version" | "comment" | "view" | "view_read" | "agent" | "job"
		>();
	});

	it("accepts a real measure and refuses a misspelt one", () => {
		assertType<MemberId<M>>("job.spend");
		// @ts-expect-error "spned" is not a measure of job
		assertType<MemberId<M>>("job.spned");
		assertType<MeasureId<M, "job">>("job.durationP50");
		// @ts-expect-error a measure of another source
		assertType<MeasureId<M, "job">>("artifact.count");
	});

	it("reaches a dimension through a named join, one hop only", () => {
		assertType<MemberId<M>>("job.agent.name");
		assertType<DimensionId<M, "version">>("version.artifact.kind");
		// @ts-expect-error job has no dimension called name; it is on the joined agent
		assertType<MemberId<M>>("job.name");
		// @ts-expect-error agent has no join back to job
		assertType<MemberId<M>>("agent.job.status");
	});

	it("narrows a query to the ids of its own source", () => {
		const ok: TypedQuery<M> = {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.spend" }],
			dimensions: [{ id: "d1", member: "job.agent.name" }],
			time: {
				dimension: "job.createdAt",
				grain: "month",
				range: { last: 6, unit: "month", includeCurrent: true },
			},
			filters: { member: "job.status", op: "equals", values: ["done"] },
			order: [{ by: "m1", dir: "desc" }],
		};
		assertType<TypedQuery<M>>(ok);

		type JobQuery = Extract<TypedQuery<M>, { source: "job" }>;
		assertType<JobQuery["measures"][number]["measure"]>("job.count");
		// @ts-expect-error a measure of another source
		assertType<JobQuery["measures"][number]["measure"]>("artifact.count");
		assertType<TypedQuery<M>>({
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m1", measure: "job.count" }],
			// @ts-expect-error not a dimension job can reach
			filters: { member: "job.state", op: "equals", values: ["done"] },
		});
	});

	it("holds when the model is written inline", () => {
		const inline = defineModel({
			version: 1,
			tenant: { keys: ["org"] },
			sources: {
				order: {
					table: "order",
					in: "main",
					key: ["id"],
					tenant: { columns: { org: "org_id" } },
					policy: "all",
					measures: { revenue: { kind: "sum", of: "amount", numeric: "float", merge: "sum" } },
					dimensions: { status: { kind: "string", column: "status", collation: "binary" } },
				},
			},
		});
		assertType<MemberId<typeof inline>>("order.revenue");
		assertType<MemberId<typeof inline>>("order.status");
		// @ts-expect-error not a member
		assertType<MemberId<typeof inline>>("order.total");
	});
});
