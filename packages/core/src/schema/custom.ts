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
import { map, strict } from "./strict";
import { type JsonSchema, jsonSchema } from "./tools";

// The custom data layer's requests as Zod schemas, so a host in another language reads them as
// JSON Schema: the same shapes `engine/custom/request.ts` types.

const text = z.string();
const list = <T extends z.ZodType>(item: T) => z.array(item).readonly();

const timeStorage = z.union([
	z.enum(["timestamptz", "date", "epoch_ms", "epoch_s", "text_parseable"]),
	strict({
		timestamp: strict({
			zone: text,
			ambiguous: z.enum(["earlier", "later", "exclude"]),
			nonexistent: z.enum(["shift_forward", "exclude"]),
		}),
	}),
	strict({
		iso_utc_fixed: strict({ constraint: text, fractionDigits: z.number() }),
	}),
]);
const readTime = strict({ column: text, storage: timeStorage });
const numeric = z.union([
	z.literal("float"),
	strict({ scale: z.number().int(), stored: z.enum(["decimal", "minor_units"]) }),
]);
const calendar = strict({
	timezone: text,
	weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]),
	fiscalYearStartMonth: z.number().int(),
});
/** A source's table and its schema, or else the model's own sql for it. */
const relation = <S extends z.ZodRawShape>(shape: S) =>
	z.union([
		strict({ ...shape, table: text, schema: text.exactOptional() }),
		strict({ ...shape, sql: text }),
	]);
const join = relation({ name: text, to: text, on: list(z.tuple([text, text]).readonly()) });
const source = relation({ name: text });

/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
const expr: z.ZodType<ReadExpr> = z.lazy(() =>
	z.union([
		strict({ col: text }),
		strict({ lit: primitive }),
		strict({ op: z.enum(["+", "-", "*"]), args: z.tuple([expr, expr]).readonly() }),
		strict({ fn: z.enum(EXPR_FUNCTIONS), args: list(expr) }),
		strict({
			case: list(
				strict({
					when: strict({ left: expr, op, values: list(primitive) }),
					// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
					then: expr,
				}),
			),
			else: expr.exactOptional(),
		}),
		strict({
			datePart: z.enum(["year", "quarter", "month", "week", "day", "hour", "dow"]),
			of: readTime,
		}),
		strict({ elapsed: strict({ start: readTime, end: readTime }) }),
	]),
);

/* oxlint-enable unicorn/no-thenable */

const value = z.union([
	strict({ kind: z.literal("string"), column: text, collation: z.enum(["binary", "ci"]) }),
	strict({ kind: z.enum(["number", "boolean"]), column: text }),
	strict({ kind: z.literal("time"), column: text, storage: timeStorage }),
	strict({
		kind: z.literal("bucket"),
		of: text,
		edges: list(z.number()),
		labels: list(text),
	}),
	strict({ kind: z.literal("expr"), expr, type: z.enum(["string", "number", "boolean"]) }),
]);

const field: z.ZodType<ReadField> = z.lazy(() =>
	strict({
		member: text,
		through: strict({ join, seen: filter }).exactOptional(),
		value,
	}),
);

const filter: z.ZodType<ReadFilter> = z.lazy(() =>
	z.union([
		strict({ all: list(filter) }),
		strict({ any: list(filter) }),
		strict({ not: filter }),
		strict({ field, op, values: list(primitive) }),
		strict({ column: text, op, values: list(primitive) }),
		strict({ range: strict({ time: readTime, from: text, to: text }) }),
		strict({ exists: strict({ join, where: filter }) }),
	]),
);

const operand = z.union([
	strict({ column: text }),
	strict({ expr }),
	strict({ terms: list(strict({ column: text, coefficient: z.number() })) }),
]);

const where = filter.exactOptional();
const measure = z.union([
	strict({
		kind: z.literal("count"),
		distinct: text.exactOptional(),
		of: operand.exactOptional(),
		numeric: numeric.exactOptional(),
		where,
	}),
	strict({ kind: z.enum(["sum", "min", "max"]), of: operand, numeric, where }),
	strict({ kind: z.literal("percentile"), of: operand, p: z.number(), where }),
]);

const dir = z.enum(["asc", "desc"]);
const order = strict({
	by: z.union([strict({ dimension: z.number().int() }), strict({ measure: z.number().int() })]),
	dir,
});

export const groupedReadSchema: z.ZodType<GroupedRead> = strict({
	source,
	tenant: map(z.string()),
	calendar,
	where: filter,
	dimensions: list(field),
	bucket: strict({ time: readTime, grain }).exactOptional(),
	measures: list(measure),
	restrict: strict({
		fields: list(field),
		keys: list(list(primitive)),
		negate: z.boolean(),
	}).exactOptional(),
	order: list(order).exactOptional(),
	limit: z.number().int().exactOptional(),
});

export const recordsReadSchema: z.ZodType<RecordsRead> = strict({
	source,
	tenant: map(z.string()),
	calendar,
	where: filter,
	columns: list(field),
	order: list(strict({ field, dir })),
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
