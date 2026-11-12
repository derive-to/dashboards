import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CASES, OWNER } from "../conformance/cases";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import type { WireQuery } from "../src/index";
import { type DataRow, evaluate, type OracleInput } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";

/**
 * Laws that hold for any data, not only the hand-computed rows: generated jobs, artifacts
 * and versions are added to the conformance data and the answers are compared.
 */
const base = {
	model: deriveModel,
	principal: OWNER,
	now: new Date(Date.UTC(2026, 10, 11)),
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const,
};
const run = (data: OracleInput["data"], query: WireQuery, more: Partial<OracleInput> = {}) =>
	evaluate({ ...base, data, query, ...more });
/** Cases on Derive's rows that run in workspace o1, so rows added to o2 must not change their answers. */
const inO1 = CASES.filter((c) => {
	if (c.fixture !== undefined) return false;
	const principal = c.principal ?? OWNER;
	const tenant = principal.channel === "user" ? principal.viewer.tenant : principal.tenant;
	return !("error" in c.expect) && tenant.org === "o1";
});

const job = (org: fc.Arbitrary<string>): fc.Arbitrary<DataRow> =>
	fc.record({
		id: fc.uuid(),
		org_id: org,
		agent_id: fc.constantFrom("ag1", "derive", "ag9", "gone"),
		kind: fc.constantFrom("run", "ask"),
		status: fc.constantFrom("done", "failed", null),
		asked_by: fc.constantFrom("u1", "u2", null),
		cost_micro_usd: fc.option(fc.integer({ min: 0, max: 10_000_000 }), { nil: null }),
		started_at: fc.constant(null),
		finished_at: fc.constant(null),
		created_at: fc.constantFrom(
			"2026-11-01T05:00:00Z",
			"2026-11-03T23:59:59Z",
			"2026-10-30T00:00:00Z",
		),
	});
const artifact = (org: fc.Arbitrary<string>): fc.Arbitrary<DataRow> =>
	fc.record({
		id: fc.uuid(),
		org_id: org,
		kind: fc.constantFrom("page", "deck"),
		workspace_access: fc.constantFrom("member", "none"),
		removed_at: fc.constant(null),
		created_at: fc.constant("2026-11-02T00:00:00Z"),
	});
const withRows = (jobs: DataRow[], artifacts: DataRow[]) => ({
	...DERIVE_ROWS,
	job: [...(DERIVE_ROWS.job ?? []), ...jobs],
	artifact: [...(DERIVE_ROWS.artifact ?? []), ...artifacts],
});
const count = (result: ReturnType<typeof run>) => {
	const cell = result.rows[0]?.at(-1);
	return typeof cell === "object" && cell !== null ? Number(cell.v) : Number.NaN;
};

describe("the oracle, on any data", () => {
	it("never lets another workspace's rows change an answer", () => {
		const other = fc.constant("o2");
		fc.assert(
			fc.property(
				fc.array(job(other), { maxLength: 6 }),
				fc.array(artifact(other), { maxLength: 4 }),
				(jobs, artifacts) => {
					for (const c of inO1) {
						const options = c.locks === undefined ? {} : { locks: c.locks };
						const before = run(DERIVE_ROWS, c.query, {
							principal: c.principal ?? OWNER,
							...options,
						});
						const after = run(withRows(jobs, artifacts), c.query, {
							principal: c.principal ?? OWNER,
							...options,
						});
						expect(after).toEqual(before);
					}
				},
			),
			{ numRuns: 25 },
		);
	});

	const jobs = fc.array(job(fc.constantFrom("o1", "o2")), { maxLength: 10 });
	const leaf = fc.record({
		member: fc.constantFrom("job.status", "job.kind", "job.agent.name"),
		op: fc.constantFrom("equals", "notEquals", "in", "notIn", "set", "notSet"),
		values: fc.array(fc.constantFrom("done", "failed", "run", "ask", "Builder", "Derive"), {
			maxLength: 2,
		}),
	});
	const counted: WireQuery = {
		kind: "aggregate",
		source: "job",
		measures: [{ as: "m1", measure: "job.count" }],
	};

	it("never adds a row when a filter is added", () => {
		fc.assert(
			fc.property(jobs, leaf, (extra, filter) => {
				const data = withRows(extra, []);
				return count(run(data, { ...counted, filters: filter })) <= count(run(data, counted));
			}),
		);
	});

	it("never adds a row when a lock is added", () => {
		fc.assert(
			fc.property(jobs, fc.constantFrom("Builder", "Derive", "Other"), (extra, name) => {
				const data = withRows(extra, []);
				const locks = [
					{ on: "agent", filter: { member: "agent.name", op: "equals" as const, values: [name] } },
				];
				return count(run(data, counted, { locks })) <= count(run(data, counted));
			}),
		);
	});

	it("splits a count into groups that add up to it, nulls included", () => {
		fc.assert(
			fc.property(
				jobs,
				fc.constantFrom("job.status", "job.kind", "job.agent.name"),
				(extra, member) => {
					const data = withRows(extra, []);
					const grouped = run(data, { ...counted, dimensions: [{ as: "d1", member }] });
					const sum = grouped.rows.reduce(
						(total, row) => total + Number((row[1] as { v: string }).v),
						0,
					);
					return sum === count(run(data, counted));
				},
			),
		);
	});

	it("gives the same answer whatever order the rows are stored in", () => {
		fc.assert(
			fc.property(jobs, (extra) => {
				const data = withRows(extra, []);
				const reversed = { ...data, job: [...data.job].toReversed() };
				const query = { ...counted, dimensions: [{ as: "d1" as const, member: "job.status" }] };
				expect(run(reversed, query)).toEqual(run(data, query));
			}),
		);
	});
});
