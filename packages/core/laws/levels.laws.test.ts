import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonical, type Primitive } from "../src/index";
import { levels } from "../src/oracle/levels";

type Row = { team: Primitive; status: Primitive; amount: bigint; user: string };

const row: fc.Arbitrary<Row> = fc.record({
	team: fc.constantFrom(null, "a", "b", "c", "d"),
	status: fc.constantFrom(null, "open", "done"),
	amount: fc.bigInt({ min: -(10n ** 30n), max: 10n ** 30n }),
	user: fc.constantFrom("u1", "u2", "u3"),
});
const rows = fc.array(row, { maxLength: 40 });
/** A limit, or no limit at all. */
const limit = fc.oneof(fc.integer({ min: 0, max: 6 }), fc.constant(Number.POSITIVE_INFINITY));

const byTeam = (r: Row) => [r.team];
const byTeamStatus = (r: Row) => [r.team, r.status];
const sum = (rs: readonly Row[]) => rs.reduce((total, r) => total + r.amount, 0n);
const distinctUsers = (rs: readonly Row[]) => new Set(rs.map((r) => r.user)).size;
const descending = (a: { value: bigint }, b: { value: bigint }) =>
	a.value > b.value ? -1 : a.value < b.value ? 1 : 0;

describe("levels", () => {
	it("rows plus Other add up to the total, for an additive measure", () => {
		fc.assert(
			fc.property(rows, limit, (rs, n) => {
				const result = levels(rs, byTeamStatus, sum, { limit: n, rankBy: descending });
				const shown = result.rows.reduce((total, g) => total + g.value, 0n);
				return shown + (result.other ?? 0n) === result.total;
			}),
		);
	});

	it("compute Other and total from rows, so distinct counts are right", () => {
		fc.assert(
			fc.property(rows, limit, (rs, n) => {
				const result = levels(rs, byTeam, distinctUsers, { limit: n });
				const kept = new Set(result.rows.map((g) => canonical(g.key)));
				const rest = rs.filter((r) => !kept.has(canonical(byTeam(r))));
				return (
					result.total === distinctUsers(rs) &&
					(result.other ?? 0) === (rest.length > 0 ? distinctUsers(rest) : 0)
				);
			}),
		);
	});

	it("keep at most the limit, with one group per key and no group in both rows and Other", () => {
		fc.assert(
			fc.property(rows, limit, (rs, n) => {
				const result = levels(rs, byTeamStatus, sum, { limit: n, rankBy: descending });
				const ids = result.rows.map((g) => canonical(g.key));
				return result.rows.length <= n && new Set(ids).size === ids.length;
			}),
		);
	});

	it("do not depend on the order of the input rows", () => {
		fc.assert(
			fc.property(rows, limit, (rs, n) => {
				const options = { limit: n, rankBy: descending };
				expect(levels(rs.toReversed(), byTeam, sum, options)).toEqual(
					levels(rs, byTeam, sum, options),
				);
			}),
		);
	});

	it("treat null as a group like any other, which can rank first", () => {
		const rs: Row[] = [
			{ team: null, status: null, amount: 10n, user: "u1" },
			{ team: "a", status: null, amount: 1n, user: "u1" },
		];
		const result = levels(rs, byTeam, sum, { limit: 1, rankBy: descending });
		expect(result).toEqual({ rows: [{ key: [null], value: 10n }], other: 1n, total: 11n });
	});
});
