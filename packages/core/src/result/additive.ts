import type { FormulaNode } from "../query/types";
import type { ResultColumn } from "./types";

// Whether a column's values add up across the parts of a split. A measure says it by the
// model's merge rule (`mergesBySum`), a calc by its formula (`calcAddsUp`), and every reader
// asks `addsUp`. `laws/additive.laws.test.ts` holds each `true` to the oracle.

/**
 * Whether the parts of a split may be stacked or summed into a whole: only where the answer's
 * column says its values add up. An answer that does not say (one from an older server) is
 * never stacked or summed. Every renderer asks here; none reads `additive` itself.
 */
export function addsUp(column: Pick<ResultColumn, "additive">): boolean {
	return column.additive === true;
}

/**
 * What a formula's value is across the parts of a split: the same in every part, one that
 * adds up to the whole's, or neither.
 */
type Across = "constant" | "additive" | "neither";

type Operator = "+" | "-" | "*" | "/";

/**
 * What two operands make, where it is not "neither". Sums and differences of values that add
 * up add up, and so does one times or over a constant. A constant offset does not: it would
 * be counted once for each part.
 */
const MAKES: Record<Operator, Partial<Record<`${Across} ${Across}`, Across>>> = {
	"+": { "additive additive": "additive", "constant constant": "constant" },
	"-": { "additive additive": "additive", "constant constant": "constant" },
	"*": {
		"additive constant": "additive",
		"constant additive": "additive",
		"constant constant": "constant",
	},
	"/": { "additive constant": "additive", "constant constant": "constant" },
};

/**
 * A ref to the total or the bucket is the same in every part. A ref to the entry's own row
 * adds up when the entry does. A previous value does not: the comparison period can hold a
 * group the period asked lacks, and that group is a part of the whole's previous value only.
 */
function refAcross(
	node: Extract<FormulaNode, { ref: string }>,
	additive: ReadonlyMap<string, boolean>,
): Across {
	if (node.of === "total" || node.of === "bucket") return "constant";
	return node.of === undefined && additive.get(node.ref) === true ? "additive" : "neither";
}

function across(node: FormulaNode, additive: ReadonlyMap<string, boolean>): Across {
	if ("lit" in node) return "constant";
	if ("ref" in node) return refAcross(node, additive);
	const first = across(node.args[0], additive);
	// The size of a value that adds up does not: parts of either sign would each count whole.
	if (node.op === "abs") return first === "constant" ? "constant" : "neither";
	return MAKES[node.op][`${first} ${across(node.args[1], additive)}`] ?? "neither";
}

/**
 * Whether a calc's values add up across the parts of a split, from its formula: `additive`
 * says it of each entry the formula can name (the measures, and the calcs before it). So a
 * share of the total adds up and a rate does not. Cells are rounded when written, so the
 * parts of a quotient add up to the whole to within that rounding. A calc is null where a
 * cell it reads is, and a part with no value adds nothing.
 */
export function calcAddsUp(formula: FormulaNode, additive: ReadonlyMap<string, boolean>): boolean {
	return across(formula, additive) === "additive";
}
