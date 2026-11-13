import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { composeTile, type Doc, type Picks } from "../src/index";
import { evaluate } from "../src/oracle/index";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, principal } from "./engine-queries";

/**
 * A viewer's picks only ever narrow a tile: whatever the dashboard's own filter and lock, and
 * whoever is looking, a tile with a pick shows no group the tile without it does not, and no
 * group's count goes up. A pick can never reach past the lock or the viewer's access.
 */

const NOW = new Date(Date.UTC(2026, 10, 11));
const STATUSES = ["done", "failed", "run"] as const;

const scopeFilter = fc.option(
	fc.record({
		op: fc.constantFrom("equals" as const, "notEquals" as const),
		value: fc.constantFrom(...STATUSES),
	}),
	{ nil: undefined },
);
const lockFilter = fc.option(fc.constantFrom("writer", "Writer", "zz"), { nil: undefined });
const pick = fc.record({
	op: fc.constantFrom("in" as const, "notIn" as const),
	values: fc.subarray([...STATUSES], { minLength: 1 }),
});

type Input = Parameters<typeof evaluate>[0];

function docOf(scope: { op: "equals" | "notEquals"; value: string } | undefined, lock?: string) {
	const doc: Doc = {
		specVersion: 1,
		meta: { title: "Jobs" },
		tabs: [{ id: "main", title: "Overview", layout: [] }],
		widgets: {
			jobs: {
				kind: "bar",
				title: "Jobs",
				queries: {
					main: {
						kind: "aggregate",
						source: "job",
						measures: [{ id: "n", measure: "job.count" }],
						dimensions: [{ id: "k", member: "job.kind" }],
					},
				},
			},
		},
		controls: [
			{
				id: "status",
				label: "Status",
				kind: "filter",
				member: "job.status",
				ops: ["in", "notIn"],
				values: [...STATUSES],
				multi: true,
			},
		],
		scope: {
			bySource:
				scope === undefined
					? {}
					: { job: { id: "f", member: "job.status", op: scope.op, values: [scope.value] } },
			...(lock === undefined
				? {}
				: {
						lock: [
							{
								id: "l",
								on: "agent",
								filter: { id: "x", member: "agent.name", op: "equals", values: [lock] },
							},
						],
					}),
		},
	};
	return doc;
}

/** The tile's answer as `kind -> count`, for one viewer. */
function answer(doc: Doc, picks: Picks, p: Input["principal"], c: Input["calendar"]) {
	const tile = composeTile({ model: deriveModel, doc, widgetId: "jobs", picks });
	const rows = evaluate({
		model: deriveModel,
		data: DERIVE_ROWS,
		query: tile.query,
		principal: p,
		// The lock names no viewer value, so each entry is already bound.
		locks: tile.lock.flatMap((l) =>
			"values" in l.filter ? [{ on: l.on, filter: { ...l.filter, values: l.filter.values } }] : [],
		),
		now: NOW,
		calendar: c,
	}).rows;
	const count = (cell: unknown) =>
		Number(typeof cell === "object" && cell !== null && "v" in cell ? cell.v : cell);
	return new Map(rows.map((row) => [row[0], count(row[1])]));
}

describe("picks", () => {
	it("only narrow a tile: no new group, and no count goes up", () => {
		fc.assert(
			fc.property(
				scopeFilter,
				lockFilter,
				pick,
				principal,
				calendar,
				(scope, lock, picked, p, c) => {
					const doc = docOf(scope, lock);
					const without = answer(doc, {}, p, c);
					const withPick = answer(doc, { status: picked }, p, c);
					const grew = [...withPick].filter(([k, n]) => n > (without.get(k) ?? 0));
					expect(grew).toEqual([]);
				},
			),
			{ numRuns: 300 },
		);
	});
});
