import type { FormulaNode } from "../query/types";
import type { ResultColumn } from "./types";

// Whether a column's values add up across the parts of a split. A measure says it by the
// model's merge rule (`mergesBySum`), a calc by its formula (`calcAddsUp`), and every reader
// asks `addsUp`. `laws/additive.laws.test.ts` holds each `true` to the oracle.

/**
 * Whether the parts of a split may be stacked or summed into a whole: only where the answer's
 * column says its values add up. An answer that does not say (one from an older server) is
 * never stacked or summed. Every renderer asks here; none reads `additive` itself. The parts
 * are the groups of one time bucket: a share of its bucket adds up across them, which is what
 * a chart stacks, and not across the buckets, each of which has its own whole.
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
 * What two operands make, where it is not "neither". A value that adds up still does when it
 * is scaled: times or over a constant. A constant offset does not: it would be counted once
 * for each part. Nor does a sum or a difference of two values that each add up: a calc has no
 * value where either has none, so a part with one and not the other would be left out whole
 * (gross less refunds, where a part has no refunds).
 */
const MAKES: Record<Operator, Partial<Record<`${Across} ${Across}`, Across>>> = {
	"+": { "constant constant": "constant" },
	"-": { "constant constant": "constant" },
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
 * says it of each entry the formula can name (the measures, and the calcs before it). A calc
 * adds up when it is one value that adds up, scaled by constants: a share of the total does,
 * and a rate, an offset or a sum of two entries does not. Cells are rounded when written, so
 * the parts of a quotient add up to the whole to within that rounding. A part with no value
 * adds nothing.
 */
export function calcAddsUp(formula: FormulaNode, additive: ReadonlyMap<string, boolean>): boolean {
	return across(formula, additive) === "additive";
}
