import { z } from "zod";
import { RESERVED_KEY } from "../model/validate/issues";
import { NEGATIVE_OPS, NULL_OPS, POSITIVE_OPS, type WireFilter } from "../query/filter";
import { COMPARE_BACK_MOST, type FormulaNode, type WireQuery } from "../query/types";
import { parseDate, parseTextTime } from "../time/instant";
import type { Issue } from "../types/primitives";
import { checkPositions } from "./aliases";
import { withNullOpValues } from "./null-ops";
import { either, map, name, pathOf, strict } from "./strict";

/**
 * The schemas a query from outside is checked against before anything reads it. Like every
 * schema of input, each object is `strict`: a typo is an error, never a silently ignored option.
 */
export { name };

/**
 * The id a client gives a widget, tab or filter it adds: short, plain characters, and never a
 * name JavaScript objects reserve, so it is safe as a key anywhere it is kept.
 */
export const idSchema = z
	.string()
	.regex(/^[A-Za-z0-9][\w.:-]{0,127}$/u, {
		error: "An id is 1 to 128 letters, digits, _ . : or -, starting with a letter or digit.",
	})
	.refine((id) => !RESERVED_KEY.test(id), { error: "That id is reserved; pick another." });
export const primitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const op = z.enum([...POSITIVE_OPS, ...NEGATIVE_OPS, ...NULL_OPS]);
export const viewerRef = z.union([
	z.literal("id"),
	z.literal("roles"),
	z.templateLiteral(["attributes.", name]),
]);

/** A filter as it runs: a tree of conditions on members. */
export const wireFilterSchema: z.ZodType<WireFilter> = z.lazy(() => filter);

const filter: z.ZodType<WireFilter> = z.lazy(() =>
	either([
		strict({ all: z.array(filter).max(100).readonly() }),
		strict({ any: z.array(filter).max(100).readonly() }),
		strict({ not: filter }),
		strict({ member: name, op, values: z.array(primitive).max(1000).readonly() }),
		strict({ member: name, op, viewer: viewerRef }),
		strict({ some: strict({ join: name, where: filter }) }),
		strict({ none: strict({ join: name, where: filter }) }),
	]),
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
	either([
		strict({
			ref: z.union([measureAlias, calcAlias]),
			of: z.enum(["total", "bucket", "previous"]).exactOptional(),
		}),
		strict({ lit: z.number() }),
		strict({
			op: z.enum(["+", "-", "*", "/"]),
			args: z.tuple([formula, formula]).readonly(),
		}),
		strict({ op: z.literal("abs"), args: z.tuple([formula]).readonly() }),
	]),
);

/** Values a query gives a member or its source, by parameter name (`ParamDefs`). */
export const params = map(z.union([z.string().max(10_000), z.number(), z.boolean()]))
	.refine((p) => Object.keys(p).length <= 20, { error: "A query gives at most 20 parameters." })
	.readonly();

export const grain = z.enum(["minute", "hour", "day", "week", "month", "quarter", "year"]);
const rangeEnd = z
	.string()
	.refine((text) => parseDate(text) !== undefined || parseTextTime(text) !== undefined, {
		message: "A range end is a date (2026-03-01) or a time with its offset (2026-03-01T09:00:00Z).",
	});
/** A range counted back from now, wherever one is written: a query, a control's preset, a pick. */
export const relativeRange = strict({
	// A week of minutes.
	last: z.number().int().min(1).max(10_080),
	unit: grain,
	// Left out, the last `n` whole units: the current, partial one is asked for by name.
	includeCurrent: z.boolean().default(false),
	rolling: z.literal(true).exactOptional(),
}).refine(({ last, unit }) => last <= 1000 || unit === "minute" || unit === "hour", {
	message: "A range of days or longer units counts at most 1000 of them.",
	path: ["last"],
});
export const range = either([relativeRange, strict({ from: rangeEnd, to: rangeEnd })]);

/**
 * A query's time: its dimension, grain, range and comparison, and with a grain its whole. The
 * whole is the query without its grain, so a query with none has nothing to add it to.
 */
export const time = strict({
	dimension: name,
	grain: grain.exactOptional(),
	range,
	compare: z
		.union([
			z.enum(["previous_period", "previous_year"]),
			strict({
				back: z.number().int().min(1).max(COMPARE_BACK_MOST),
				unit: z.enum(["day", "week", "month", "quarter", "year"]),
			}),
		])
		.exactOptional(),
	whole: z.literal(true).exactOptional(),
}).refine((t) => t.whole === undefined || t.grain !== undefined, {
	error:
		"The whole of a query is the query without its grain: give it a grain, or leave whole out.",
	path: ["whole"],
});

/** The query's fields, before its ids are checked against each other. */
const wireQueryShape = strict({
	kind: z.literal("aggregate"),
	source: name,
	measures: z
		.array(
			strict({
				id: measureAlias,
				measure: name,
				filter: filter.exactOptional(),
				label: name.exactOptional(),
				params: params.exactOptional(),
				places: z.number().int().min(0).max(6).exactOptional(),
				durationUnit: z.enum(["day", "hour", "minute", "second"]).exactOptional(),
			}),
		)
		.min(1)
		.max(20)
		.readonly(),
	dimensions: z
		.array(
			strict({
				id: dimensionAlias,
				member: name,
				label: name.exactOptional(),
				params: params.exactOptional(),
				limit: z.number().int().min(1).max(1000).exactOptional(),
				other: z.boolean().exactOptional(),
				rankBy: strict({
					by: z.union([measureAlias, calcAlias]),
					dir: z.enum(["asc", "desc"]),
				}).exactOptional(),
			}),
		)
		.max(10)
		.readonly()
		.exactOptional(),
	time: time.exactOptional(),
	filters: filter.exactOptional(),
	calc: z
		.array(
			strict({
				id: calcAlias,
				formula,
				format: z.enum(["number", "percent", "currency", "duration"]).exactOptional(),
				label: z.string().min(1).max(200).exactOptional(),
				better: z.enum(["higher", "lower"]).exactOptional(),
				readsAs: z.union([measureAlias, calcAlias]).exactOptional(),
				places: z.number().int().min(0).max(6).exactOptional(),
				durationUnit: z.enum(["day", "hour", "minute", "second"]).exactOptional(),
			}),
		)
		.max(20)
		.readonly()
		.exactOptional(),
	order: z
		.array(
			strict({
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
	params: params.exactOptional(),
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
			path: pathOf(problem),
		})),
	};
}
