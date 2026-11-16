import type { ValueLeaf, VariableLeaf, ViewerLeaf, WireFilter } from "../../query/filter";
import type { Issue } from "../../types/primitives";
import type { Expr, ExprCondition, PolicyFilter } from "../types";
import { byKey, type Check, fields, lacking, listOf } from "./fields";
import type { Path } from "./issues";

// The fields of the trees a model nests: its filters, a row rule's filter, an expression.

/** Every field name of `T`, of every variant when it is a union. */
type FieldOf<T> = T extends unknown ? keyof T & string : never;

/** The fields of `T`, every one and no other. */
export const fieldsOf =
	<T>() =>
	<const L extends readonly FieldOf<T>[]>(
		list: L & (Exclude<FieldOf<T>, L[number]> extends never ? unknown : never),
	): readonly string[] =>
		list;

/** A filter's leaf as a model writes it. `broad` is the engine's own mark on a query's filter, never a model's. */
type ModelLeaf = Omit<ValueLeaf, "broad"> | ViewerLeaf | VariableLeaf;
type Through = Extract<WireFilter, { some: unknown }>["some"];

export function filter(value: unknown, path: Path): Issue[] {
	return FILTER(value, path);
}
const group = (key: string, inner: Check) => fields(`a filter's ${key}`, [key], { [key]: inner });
const child = fields("a filter through a join", fieldsOf<Through>()(["join", "where"]), {
	where: filter,
});
const FILTER_KEYS = ["all", "any", "not", "some", "none", "member"];
const FILTER = byKey(
	"a filter",
	{
		all: group("all", listOf("a filter's all", filter)),
		any: group("any", listOf("a filter's any", filter)),
		not: group("not", filter),
		some: group("some", child),
		none: group("none", child),
		member: fields(
			"a filter",
			fieldsOf<ModelLeaf>()(["member", "op", "values", "viewer", "variable"]),
			{ values: listOf("a filter's values") },
		),
	},
	lacking("A filter", FILTER_KEYS),
);

// A row rule's filter speaks about columns. `exists` is reserved and named by its own check, and
// a leaf with no column by its own too.
export function policyFilter(value: unknown, path: Path): Issue[] {
	return POLICY_FILTER(value, path);
}
const POLICY_FILTER = byKey(
	"a row rule's filter",
	{
		exists: () => [],
		all: group("all", listOf("a filter's all", policyFilter)),
		any: group("any", listOf("a filter's any", policyFilter)),
		not: group("not", policyFilter),
	},
	fields(
		"a row rule's filter",
		fieldsOf<Extract<PolicyFilter, { column: unknown }>>()(["column", "op", "values", "viewer"]),
		{ values: listOf("a row rule's values") },
	),
);

/** The variant of an expression that holds a field. */
type Variant<K extends string> = Extract<Expr, Record<K, unknown>>;

export function expr(value: unknown, path: Path): Issue[] {
	return EXPR(value, path);
}
const CONDITION = fields(
	"a case's condition",
	fieldsOf<ExprCondition>()(["left", "op", "values"]),
	{ left: expr, values: listOf("a condition's values") },
);
/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
const BRANCH = fields(
	"a case's branch",
	fieldsOf<Variant<"case">["case"][number]>()(["when", "then"]),
	{
		when: CONDITION,
		// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
		then: expr,
	},
);
/* oxlint-enable unicorn/no-thenable */
const EXPR_FIELDS = fieldsOf<Expr>()([
	"col",
	"lit",
	"op",
	"args",
	"fn",
	"case",
	"else",
	"datePart",
	"of",
	"elapsed",
]);
const args = { args: listOf("an expression's args", expr) };
const EXPR = byKey(
	"an expression",
	{
		col: fields("a column expression", fieldsOf<Variant<"col">>()(["col"])),
		lit: fields("a literal", fieldsOf<Variant<"lit">>()(["lit"])),
		op: fields("an arithmetic expression", fieldsOf<Variant<"op">>()(["op", "args"]), args),
		fn: fields("a function call", fieldsOf<Variant<"fn">>()(["fn", "args"]), args),
		case: fields("a case expression", fieldsOf<Variant<"case">>()(["case", "else"]), {
			case: listOf("a case's branches", BRANCH),
			else: expr,
		}),
		datePart: fields("a datePart expression", fieldsOf<Variant<"datePart">>()(["datePart", "of"])),
		elapsed: fields("an elapsed expression", fieldsOf<Variant<"elapsed">>()(["elapsed"]), {
			elapsed: fields("elapsed", fieldsOf<Variant<"elapsed">["elapsed"]>()(["start", "end"])),
		}),
	},
	lacking("An expression", EXPR_FIELDS),
);
