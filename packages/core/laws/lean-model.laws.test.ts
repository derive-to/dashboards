import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NEGATIVE_OPS, NULL_OPS, type Op, POSITIVE_OPS } from "../src/index";
import { evaluateLeaf } from "../src/oracle/index";
import { OPERAND_LISTS, VALUES_DOMAIN } from "./domain";

/**
 * Differential test against the Lean model in /lean.
 *
 * The theorems there are proven about the Lean model, not about this TypeScript. This test
 * is the bridge: `lean/table.txt` holds the model's answer for every operator, value and
 * operand list in the small world, printed by `lean/Table.lean`, and the oracle must give
 * the same answer in every case. CI rebuilds the table from the proofs and fails if the
 * committed file is stale.
 */
const OPS: readonly Op[] = [...POSITIVE_OPS, ...NEGATIVE_OPS, ...NULL_OPS];
const table = readFileSync(new URL("../../../lean/table.txt", import.meta.url), "utf8").trim();

describe("the TypeScript oracle and the Lean model", () => {
	const cases = OPS.flatMap((op) =>
		VALUES_DOMAIN.flatMap((v) => OPERAND_LISTS.map((xs) => ({ op, v, xs }))),
	);

	it("cover the same cases", () => {
		expect(table.length).toBe(cases.length);
	});

	it("agree on every case", () => {
		const differs = cases.findIndex(
			({ op, v, xs }, i) => evaluateLeaf(v, op, xs) !== (table[i] === "1"),
		);
		expect(differs === -1 ? "agree" : cases[differs]).toBe("agree");
	});
});
