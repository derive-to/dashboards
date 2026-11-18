import { z } from "zod";
import { NEGATIVE_OPS, NULL_OPS, POSITIVE_OPS, type WireFilter } from "../query/filter";
import type { FormulaNode, WireQuery } from "../query/types";
import { parseDate, parseTextTime } from "../time/instant";
import type { Issue } from "../types/primitives";
import { checkPositions } from "./aliases";
import { withNullOpValues } from "./null-ops";
import { unionError } from "./union-error";

/**
 * The schemas everything from outside is checked against before anything reads it: queries,
 * strict, so a typo is an error rather than a silently ignored option; and dashboard documents,
 * loose at every level, so a key a newer version wrote survives a round trip through this one.
 */
export const name = z.string().min(1).max(200);

const RESERVED = /^(?:__proto__|constructor|prototype)$/u;

/**
 * The id a client gives a widget, tab or filter it adds: short, plain characters, and never a
 * name JavaScript objects reserve, so it is safe as a key anywhere it is kept.
 */
export const idSchema = z
	.string()
	.regex(/^[A-Za-z0-9][\w.:-]{0,127}$/u, {
		error: "An id is 1 to 128 letters, digits, _ . : or -, starting with a letter or digit.",
	})
	.refine((id) => !RESERVED.test(id), { error: "That id is reserved; pick another." });
export const primitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const op = z.enum([...POSITIVE_OPS, ...NEGATIVE_OPS, ...NULL_OPS]);
export const viewerRef = z.union([
	z.literal("id"),
	z.literal("roles"),
	z.templateLiteral(["attributes.", name]),
]);

const leaf = z.union(
	[
		z.strictObject({ member: name, op, values: z.array(primitive).max(1000).readonly() }),
		z.strictObject({ member: name, op, viewer: viewerRef }),
		z.strictObject({ member: name, op, variable: name }),
	],
	{
		error: unionError([
			["member", "op", "values"],
			["member", "op", "viewer"],
			["member", "op", "variable"],
		]),
	},
);

const filter: z.ZodType<WireFilter> = z.lazy(() =>
	z.union(
		[
			z.strictObject({ all: z.array(filter).max(100).readonly() }),
			z.strictObject({ any: z.array(filter).max(100).readonly() }),
			z.strictObject({ not: filter }),
			leaf,
			z.strictObject({ some: z.strictObject({ join: name, where: filter }) }),
			z.strictObject({ none: z.strictObject({ join: name, where: filter }) }),
		],
		{ error: unionError([["all"], ["any"], ["not"], ["member", "op"], ["some"], ["none"]]) },
	),
);

const measureAlias = z.templateLiteral(["m", z.number().int().nonnegative()], {
	error: "A measure's id in a query is m and a number: m1, m2.",
});
const dimensionAlias = z.templateLiteral(["d", z.number().int().nonnegative()], {
	error: "A dimension's id in a query is d and a number: d1, d2.",
});
const calcAlias = z.templateLiteral(["c", z.number().int().nonnegative()], {
	error: "A calculation's id in a query is c and a number: c1, c2.",
});

const formula: z.ZodType<FormulaNode> = z.lazy(() =>
	z.union([
		z.strictObject({
			ref: z.union([measureAlias, calcAlias]),
			of: z.enum(["total", "bucket", "previous"]).exactOptional(),
		}),
		z.strictObject({ lit: z.number() }),
		z.strictObject({
			op: z.enum(["+", "-", "*", "/"]),
			args: z.tuple([formula, formula]).readonly(),
		}),
		z.strictObject({ op: z.literal("abs"), args: z.tuple([formula]).readonly() }),
	]),
);

export const grain = z.enum(["hour", "day", "week", "month", "quarter", "year"]);
const rangeEnd = z
	.string()
	.refine((text) => parseDate(text) !== undefined || parseTextTime(text) !== undefined, {
		message: "A range end is a date (2026-03-01) or a time with its offset (2026-03-01T09:00:00Z).",
	});
export const range = z.union([
	z.strictObject({
		last: z.number().int().min(1).max(1000),
		unit: grain,
		includeCurrent: z.boolean(),
	}),
	z.strictObject({ from: rangeEnd, to: rangeEnd }),
]);

/** The query's fields, before its ids are checked against each other; extend this, not the schema. */
export const wireQueryShape = z.strictObject({
	kind: z.literal("aggregate"),
	source: name,
	measures: z
		.array(
			z.strictObject({
				id: measureAlias,
				measure: name,
				filter: filter.exactOptional(),
				label: name.exactOptional(),
			}),
		)
		.min(1)
		.max(20)
		.readonly(),
	dimensions: z
		.array(
			z.strictObject({
				id: dimensionAlias,
				member: name,
				limit: z.number().int().min(1).max(1000).exactOptional(),
				other: z.boolean().exactOptional(),
				rankBy: z
					.strictObject({ by: z.union([measureAlias, calcAlias]), dir: z.enum(["asc", "desc"]) })
					.exactOptional(),
			}),
		)
		.max(10)
		.readonly()
		.exactOptional(),
	time: z
		.strictObject({
			dimension: name,
			grain: grain.exactOptional(),
			range,
			compare: z.enum(["previous_period", "previous_year"]).exactOptional(),
		})
		.exactOptional(),
	filters: filter.exactOptional(),
	calc: z
		.array(
			z.strictObject({
				id: calcAlias,
				formula,
				format: z.enum(["number", "percent", "currency", "duration"]).exactOptional(),
				label: z.string().min(1).max(200).exactOptional(),
			}),
		)
		.max(20)
		.readonly()
		.exactOptional(),
	order: z
		.array(
			z.strictObject({
				by: z.union([measureAlias, calcAlias, dimensionAlias]),
				dir: z.enum(["asc", "desc"]),
			}),
		)
		.max(10)
		.readonly()
		.exactOptional(),
	limit: z.number().int().min(0).max(10_000).exactOptional(),
	other: z.boolean().exactOptional(),
	total: z.boolean().exactOptional(),
	fill: z.enum(["zero", "none"]).exactOptional(),
}) satisfies z.ZodType<WireQuery>;

/** A query from outside: its fields, then each id checked to be its entry's position. */
export const wireQuerySchema = wireQueryShape.superRefine(checkPositions);

export type ParsedQuery = { ok: true; query: WireQuery } | { ok: false; issues: Issue[] };

/** Checks an untrusted query. Every problem is reported, with the path to it. */
export function parseWireQuery(input: unknown): ParsedQuery {
	const result = wireQuerySchema.safeParse(withNullOpValues(input));
	if (result.success) return { ok: true, query: result.data };
	return {
		ok: false,
		issues: result.error.issues.map((problem) => ({
			code: "QUERY_INVALID",
			message: problem.message,
			path: problem.path.map((key) => (typeof key === "number" ? key : String(key))),
		})),
	};
}
