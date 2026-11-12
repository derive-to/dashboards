import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DERIVE_ROWS } from "../conformance/derive-rows";
import { evaluate, OracleError, type OracleResult } from "../src/oracle/index";
import { hasSegments, uncutQuery } from "../src/query/segments";
import type { WireQuery } from "../src/query/types";
import { deriveModel } from "../test/fixtures/derive-model";
import { calendar, locks, principal, query } from "./engine-queries";

const NOW = new Date(Date.UTC(2026, 10, 11));

function answer(input: Parameters<typeof evaluate>[0]): OracleResult | undefined {
	try {
		return evaluate(input);
	} catch (error) {
		if (error instanceof OracleError) return undefined;
		throw error;
	}
}

/** Each row by its bucket and dimension cells. */
function byKey(q: WireQuery, rows: OracleResult["rows"]): Map<string, unknown> {
	const width = (q.time?.grain === undefined ? 0 : 1) + (q.dimensions ?? []).length;
	return new Map(rows.map((row) => [JSON.stringify(row.slice(0, width)), row]));
}

/**
 * A cut keeps some groups and leaves the rest out; it never changes what a kept group or a
 * total reads. So every row of an answer with cuts equals the same group's row without them
 * (and without the query's limit), and the totals are the same: a share is of every row,
 * a previous value is the group's own.
 */
describe("a dimension's limit changes which groups show, never their values or the totals", () => {
	it("on generated queries with cuts", () => {
		fc.assert(
			fc.property(
				query.filter((q) => hasSegments(q)),
				principal,
				locks,
				calendar,
				(drawn, p, l, c) => {
					const q: WireQuery = { ...drawn, total: true };
					const { limit: _limit, other: _other, ...rest } = uncutQuery(q);
					const input = {
						model: deriveModel,
						data: DERIVE_ROWS,
						principal: p,
						locks: l,
						now: NOW,
						calendar: c,
					};
					const cut = answer({ ...input, query: q });
					const whole = answer({ ...input, query: rest });
					if (cut === undefined || whole === undefined) return;
					const all = byKey(q, whole.rows);
					for (const [key, row] of byKey(q, cut.rows)) expect(all.get(key)).toEqual(row);
					expect(cut.totals).toEqual(whole.totals);
				},
			),
			{ numRuns: 300 },
		);
	});
});
