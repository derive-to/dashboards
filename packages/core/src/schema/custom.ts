import { z } from "zod";
import type {
	GroupedRead,
	ReadExpr,
	ReadField,
	ReadFilter,
	RecordsRead,
} from "../engine/custom/request";
import { EXPR_FUNCTIONS } from "../model/types";
import { grain, op, primitive } from "./query";
import { type JsonSchema, jsonSchema } from "./tools";

// The custom data layer's requests as Zod schemas, so a host in another language reads them as
// JSON Schema: the same shapes `engine/custom/request.ts` types.

const text = z.string();
const list = <T extends z.ZodType>(item: T) => z.array(item).readonly();

const timeStorage = z.union([
	z.enum(["timestamptz", "date", "epoch_ms", "epoch_s", "text_parseable"]),
	z.strictObject({
		timestamp: z.strictObject({
			zone: text,
			ambiguous: z.enum(["earlier", "later", "exclude"]),
			nonexistent: z.enum(["shift_forward", "exclude"]),
		}),
	}),
	z.strictObject({
		iso_utc_fixed: z.strictObject({ constraint: text, fractionDigits: z.number() }),
	}),
]);
const readTime = z.strictObject({ column: text, storage: timeStorage });
const numeric = z.union([
	z.literal("float"),
	z.strictObject({ scale: z.number().int(), stored: z.enum(["decimal", "minor_units"]) }),
]);
const calendar = z.strictObject({
	timezone: text,
	weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]),
	fiscalYearStartMonth: z.number().int(),
});
/** A source's table and its schema, or else the model's own sql for it. */
const relation = <S extends z.ZodRawShape>(shape: S) =>
	z.union([
		z.strictObject({ ...shape, table: text, schema: text.exactOptional() }),
		z.strictObject({ ...shape, sql: text }),
	]);
const join = relation({ name: text, to: text, on: list(z.tuple([text, text]).readonly()) });
const source = relation({ name: text });

/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
const expr: z.ZodType<ReadExpr> = z.lazy(() =>
	z.union([
		z.strictObject({ col: text }),
		z.strictObject({ lit: primitive }),
		z.strictObject({ op: z.enum(["+", "-", "*"]), args: z.tuple([expr, expr]).readonly() }),
		z.strictObject({ fn: z.enum(EXPR_FUNCTIONS), args: list(expr) }),
		z.strictObject({
			case: list(
				z.strictObject({
					when: z.strictObject({ left: expr, op, values: list(primitive) }),
					// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
					then: expr,
				}),
			),
			else: expr.exactOptional(),
		}),
		z.strictObject({
			datePart: z.enum(["year", "quarter", "month", "week", "day", "hour", "dow"]),
			of: readTime,
		}),
		z.strictObject({ elapsed: z.strictObject({ start: readTime, end: readTime }) }),
	]),
);

/* oxlint-enable unicorn/no-thenable */

const value = z.union([
	z.strictObject({ kind: z.literal("string"), column: text, collation: z.enum(["binary", "ci"]) }),
	z.strictObject({ kind: z.enum(["number", "boolean"]), column: text }),
	z.strictObject({ kind: z.literal("time"), column: text, storage: timeStorage }),
	z.strictObject({
		kind: z.literal("bucket"),
		of: text,
		edges: list(z.number()),
		labels: list(text),
	}),
	z.strictObject({ kind: z.literal("expr"), expr, type: z.enum(["string", "number", "boolean"]) }),
]);

const field: z.ZodType<ReadField> = z.lazy(() =>
	z.strictObject({
		member: text,
		through: z.strictObject({ join, seen: filter }).exactOptional(),
		value,
	}),
);

const filter: z.ZodType<ReadFilter> = z.lazy(() =>
	z.union([
		z.strictObject({ all: list(filter) }),
		z.strictObject({ any: list(filter) }),
		z.strictObject({ not: filter }),
		z.strictObject({ field, op, values: list(primitive) }),
		z.strictObject({ column: text, op, values: list(primitive) }),
		z.strictObject({ range: z.strictObject({ time: readTime, from: text, to: text }) }),
		z.strictObject({ exists: z.strictObject({ join, where: filter }) }),
	]),
);

const operand = z.union([
	z.strictObject({ column: text }),
	z.strictObject({ expr }),
	z.strictObject({ terms: list(z.strictObject({ column: text, coefficient: z.number() })) }),
]);

const where = filter.exactOptional();
const measure = z.union([
	z.strictObject({
		kind: z.literal("count"),
		distinct: text.exactOptional(),
		of: operand.exactOptional(),
		numeric: numeric.exactOptional(),
		where,
	}),
	z.strictObject({ kind: z.enum(["sum", "min", "max"]), of: operand, numeric, where }),
	z.strictObject({ kind: z.literal("percentile"), of: operand, p: z.number(), where }),
]);

const dir = z.enum(["asc", "desc"]);
const order = z.strictObject({
	by: z.union([
		z.strictObject({ dimension: z.number().int() }),
		z.strictObject({ measure: z.number().int() }),
	]),
	dir,
});

export const groupedReadSchema: z.ZodType<GroupedRead> = z.strictObject({
	source,
	tenant: z.record(z.string(), z.string()),
	calendar,
	where: filter,
	dimensions: list(field),
	bucket: z.strictObject({ time: readTime, grain }).exactOptional(),
	measures: list(measure),
	restrict: z
		.strictObject({ fields: list(field), keys: list(list(primitive)), negate: z.boolean() })
		.exactOptional(),
	order: list(order).exactOptional(),
	limit: z.number().int().exactOptional(),
});

export const recordsReadSchema: z.ZodType<RecordsRead> = z.strictObject({
	source,
	tenant: z.record(z.string(), z.string()),
	calendar,
	where: filter,
	columns: list(field),
	order: list(z.strictObject({ field, dir })),
	key: list(text),
	limit: z.number().int(),
	after: list(primitive).exactOptional(),
});

/**
 * The two requests a custom source answers, as JSON Schema (draft 2020-12): for a host whose
 * data layer is not written in TypeScript.
 */
export function customReadSchemas(): { groupedRead: JsonSchema; recordsRead: JsonSchema } {
	return { groupedRead: jsonSchema(groupedReadSchema), recordsRead: jsonSchema(recordsReadSchema) };
}
