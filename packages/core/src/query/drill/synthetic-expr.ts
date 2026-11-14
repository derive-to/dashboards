import { parseMemberId } from "../../model/member";
import type { Expr, ExprCondition, SourceDef } from "../../model/types";
import { fold } from "../../value/casefold";
import type { WireFilter } from "../filter";

// A drill's own fields test rows with the model's expressions: a ratio's numerator `where`
// becomes a true-or-false expression on the source's own columns, folded where it compares
// without case, so its flag on a row agrees with the numerator's count.

/**
 * An own dimension's leaf as a condition on its column. A field that compares without case
 * compares folded, its column and its values both, as a filter on it does.
 */
function leafCondition(def: SourceDef, source: string, f: WireFilter): ExprCondition | undefined {
	if (!("member" in f) || !("values" in f) || !("op" in f)) return undefined;
	const dim = ownColumn(def, source, f.member);
	if (dim === undefined) return undefined;
	if (dim.kind !== "string" || dim.collation !== "ci")
		return { left: { col: dim.column }, op: f.op, values: f.values };
	const values = f.values.map((v) => (typeof v === "string" ? fold(v) : v));
	return { left: { fn: "lower_fold", args: [{ col: dim.column }] }, op: f.op, values };
}

/** A member's own dimension when it reads a column of the source, not through a join or a clock. */
function ownColumn(def: SourceDef, source: string, member: string) {
	const ref = parseMemberId(member);
	const dim =
		ref?.source === source && ref.join === undefined ? def.dimensions[ref.name] : undefined;
	return dim !== undefined && "column" in dim && dim.kind !== "time" ? dim : undefined;
}

export const TRUE: Expr = { lit: true };
export const FALSE: Expr = { lit: false };

/** `case when <test> then <yes> else <no> end`. */
/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
export const branch = (when: ExprCondition, yes: Expr, no: Expr): Expr => ({
	// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
	case: [{ when, then: yes }],
	else: no,
});
/* oxlint-enable unicorn/no-thenable */

/**
 * A filter as a true-or-false expression, when it is leaves on own fields joined by all, any and
 * not; undefined for anything else (a join, `some`, a viewer value).
 */
function filterExpr(def: SourceDef, source: string, f: WireFilter): Expr | undefined {
	if ("not" in f) {
		const inner = filterExpr(def, source, f.not);
		return inner === undefined ? undefined : branch(isTrue(inner), FALSE, TRUE);
	}
	if ("all" in f) return joined(def, source, f.all, true);
	if ("any" in f) return joined(def, source, f.any, false);
	const condition = leafCondition(def, source, f);
	return condition === undefined ? undefined : branch(condition, TRUE, FALSE);
}

const isTrue = (left: Expr): ExprCondition => ({ left, op: "equals", values: [true] });

/** Filters joined by all (`all`) or any, as one expression; undefined when one cannot be. */
function joined(
	def: SourceDef,
	source: string,
	list: readonly WireFilter[],
	all: boolean,
): Expr | undefined {
	const parts = list.flatMap((p) => filterExpr(def, source, p) ?? []);
	if (parts.length !== list.length) return;
	return parts.reduceRight<Expr>(
		(rest, part) => branch(isTrue(part), all ? rest : TRUE, all ? FALSE : rest),
		all ? TRUE : FALSE,
	);
}

/** A ratio's numerator's `where`, as a true-or-false expression, when it has one that can be. */
export function numeratorExpr(def: SourceDef, source: string, numerator: string): Expr | undefined {
	const top = def.measures[numerator];
	if (top === undefined) return undefined;
	// A row is the numerator's when its condition holds (every row, with none) and, for a
	// measure of a field (a sum, a distinct count), that field is set: what the numerator counts.
	const where = "where" in top ? top.where : undefined;
	const holds = where === undefined ? TRUE : filterExpr(def, source, where);
	if (holds === undefined) return undefined;
	const operand = operandOf(top);
	if (operand === undefined) return holds;
	const set = branch({ left: { col: operand }, op: "set", values: [] }, TRUE, FALSE);
	return branch(isTrue(holds), set, FALSE);
}

/** The column a measure reads, when it reads one: a sum's or average's, a distinct count's. */
function operandOf(m: SourceDef["measures"][string]): string | undefined {
	if ("of" in m && typeof m.of === "string") return m.of;
	return m.kind === "count" ? m.distinct : undefined;
}
