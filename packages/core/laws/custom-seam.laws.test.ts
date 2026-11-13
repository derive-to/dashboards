import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CustomSource, GroupedRead, ReadField, ReadFilter } from "../src/engine/index";
import type { OracleInput } from "../src/oracle/index";
import { DOMAINS } from "./custom-domains";
import { customAnswer, customSourceOf, oracleAnswer, rounded } from "./custom-engine";

/**
 * The custom law has teeth: a source that drops one part of the request answers what the
 * oracle does not, and the law finds a query that shows it. Each mutant drops one thing a
 * host owns on this path; none passes every domain.
 */
const mutant =
	(change: (r: GroupedRead) => GroupedRead) =>
	(input: OracleInput): CustomSource => {
		const real = customSourceOf(input);
		return { kind: "custom", answer: (request, context) => real.answer(change(request), context) };
	};

/** A filter with every node `drop` matches left out of its lists, and every field mapped. */
function pruned(
	f: ReadFilter,
	drop: (x: ReadFilter) => boolean,
	field: (x: ReadField) => ReadField = (x) => x,
): ReadFilter {
	const again = (x: ReadFilter) => pruned(x, drop, field);
	if ("all" in f) return { all: f.all.filter((x) => !drop(x)).map((x) => again(x)) };
	if ("any" in f) return { any: f.any.map((x) => again(x)) };
	if ("not" in f) return { not: again(f.not) };
	if ("exists" in f) return { exists: { ...f.exists, where: again(f.exists.where) } };
	if ("field" in f) return { ...f, field: field(f.field) };
	return f;
}

/** A joined field read from any row its join reaches, seen or not. */
const unseen = (x: ReadField): ReadField =>
	x.through === undefined ? x : { ...x, through: { ...x.through, seen: { all: [] } } };

const MUTANTS: Record<string, (input: OracleInput) => CustomSource> = {
	"ignores the restriction to (or away from) the kept groups": mutant(
		({ restrict: _restrict, ...r }) => r,
	),
	"ignores the order, keeping the limit": mutant(({ order: _order, ...r }) => r),
	"ignores the tenant and the row policy": mutant((r) => ({
		...r,
		where: pruned(r.where, (x) => "column" in x),
	})),
	"ignores the parent a row's tenant and policy go through": mutant((r) => ({
		...r,
		where: pruned(r.where, (x) => "exists" in x),
	})),
	"reads a joined member from rows the viewer cannot see": mutant((r) => ({
		...r,
		dimensions: r.dimensions.map(unseen),
		where: pruned(r.where, () => false, unseen),
	})),
	"ignores the time range": mutant((r) => ({ ...r, where: pruned(r.where, (x) => "range" in x) })),
	"ignores a measure's own filter": mutant((r) => ({
		...r,
		measures: r.measures.map(({ where: _where, ...m }) => m),
	})),
};

/** Whether some input of a domain tells the source apart from the oracle. */
async function toldApart(
	inputs: fc.Arbitrary<OracleInput>,
	make: (i: OracleInput) => CustomSource,
) {
	const found = await fc.check(
		fc.asyncProperty(inputs, async (input) => {
			const got = rounded(await customAnswer(input, make(input)));
			expect(got).toEqual(rounded(oracleAnswer(input)));
		}),
		{ numRuns: 500 },
	);
	return found.failed;
}

describe("a custom source that drops part of the request differs from the oracle", () => {
	for (const [name, make] of Object.entries(MUTANTS)) {
		it(`when it ${name}`, async () => {
			const results = await Promise.all(
				Object.values(DOMAINS).map((inputs) => toldApart(inputs, make)),
			);
			expect(results.some(Boolean), `no domain told "${name}" apart`).toBe(true);
		}, 60_000);
	}
});
