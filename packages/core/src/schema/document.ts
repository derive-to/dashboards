import { z } from "zod";
import type { Doc } from "../document/types";
import type { StoredFilter } from "../query/filter";
import type { Control, StoredFormulaNode, StoredQuery } from "../query/types";
import type { Issue } from "../types/primitives";
import { withNullOpValues } from "./null-ops";
import { grain, name, op, primitive, range, viewerRef } from "./query";
import { unionError } from "./union-error";

// Documents. Every node of a stored filter has an id, and every query entry has one, so edits
// and merges address them by id, never by position.

const nodeId = { id: name };

/** The keys that tell each filter node apart, in the union's order. */
const FILTER_SHAPES = [
	["all"],
	["any"],
	["not"],
	["member", "op", "values"],
	["member", "op", "viewer"],
	["member", "op", "variable"],
	["some"],
	["none"],
];

const storedFilter: z.ZodType<StoredFilter> = z.lazy(() =>
	z.union(
		[
			z.looseObject({ ...nodeId, all: z.array(storedFilter).readonly() }),
			z.looseObject({ ...nodeId, any: z.array(storedFilter).readonly() }),
			z.looseObject({ ...nodeId, not: storedFilter }),
			z.looseObject({ ...nodeId, member: name, op, values: z.array(primitive).readonly() }),
			z.looseObject({ ...nodeId, member: name, op, viewer: viewerRef }),
			z.looseObject({ ...nodeId, member: name, op, variable: name }),
			z.looseObject({ ...nodeId, some: z.looseObject({ join: name, where: storedFilter }) }),
			z.looseObject({ ...nodeId, none: z.looseObject({ join: name, where: storedFilter }) }),
		],
		{ error: unionError(FILTER_SHAPES) },
	),
);

const storedFormula: z.ZodType<StoredFormulaNode> = z.lazy(() =>
	z.union([
		z.looseObject({ ref: name, of: z.enum(["total", "bucket", "previous"]).exactOptional() }),
		z.looseObject({ lit: z.number() }),
		z.looseObject({
			op: z.enum(["+", "-", "*", "/"]),
			args: z.tuple([storedFormula, storedFormula]).readonly(),
		}),
		z.looseObject({ op: z.literal("abs"), args: z.tuple([storedFormula]).readonly() }),
	]),
);

const storedQuery = z.looseObject({
	kind: z.literal("aggregate"),
	source: name,
	measures: z
		.array(
			z.looseObject({
				id: name,
				measure: name,
				filter: storedFilter.exactOptional(),
				label: name.exactOptional(),
			}),
		)
		.readonly(),
	dimensions: z
		.array(
			z.looseObject({
				id: name,
				member: name,
				limit: z.number().int().min(1).max(1000).exactOptional(),
				other: z.boolean().exactOptional(),
				rankBy: z.looseObject({ by: name, dir: z.enum(["asc", "desc"]) }).exactOptional(),
			}),
		)
		.readonly()
		.exactOptional(),
	time: z
		.looseObject({
			dimension: name,
			grain: grain.exactOptional(),
			range,
			compare: z.enum(["previous_period", "previous_year"]).exactOptional(),
		})
		.exactOptional(),
	filters: storedFilter.exactOptional(),
	calc: z
		.array(
			z.looseObject({
				id: name,
				formula: storedFormula,
				format: z.enum(["number", "percent", "currency", "duration"]).exactOptional(),
				label: z.string().min(1).max(200).exactOptional(),
			}),
		)
		.readonly()
		.exactOptional(),
	order: z
		.array(z.looseObject({ id: name, by: name, dir: z.enum(["asc", "desc"]) }))
		.readonly()
		.exactOptional(),
	limit: z.number().int().min(0).max(10_000).exactOptional(),
	other: z.boolean().exactOptional(),
	total: z.boolean().exactOptional(),
	fill: z.enum(["zero", "none"]).exactOptional(),
}) satisfies z.ZodType<StoredQuery>;

const control: z.ZodType<Control> = z.union([
	z.looseObject({
		id: name,
		label: z.string(),
		kind: z.literal("filter"),
		member: name,
		ops: z.array(op).readonly(),
		values: z.union([z.literal("lookup"), z.array(primitive).readonly()]).exactOptional(),
		multi: z.boolean(),
	}),
	z.looseObject({
		id: name,
		label: z.string(),
		kind: z.literal("date_range"),
		min: range.exactOptional(),
		max: range.exactOptional(),
		presets: z
			.array(
				z.strictObject({
					last: z.number().int().min(1).max(1000),
					unit: grain,
					includeCurrent: z.boolean(),
				}),
			)
			.readonly(),
	}),
	z.looseObject({ id: name, label: z.string(), kind: z.literal("variable"), variable: name }),
]);

const gridUnit = z.number().int().min(0).max(10_000);

/** A widget's place on its tab, in grid units. */
export const placeSchema = z.strictObject({ x: gridUnit, y: gridUnit, w: gridUnit, h: gridUnit });

/** A renderer's options, with the one that changes the answer typed. */
export const displaySchema = z.looseObject({ keepDateRange: z.boolean().exactOptional() });

export const widgetSchema = z.looseObject({
	kind: name,
	title: z.string(),
	queries: z.record(name, storedQuery),
	display: displaySchema.exactOptional(),
});

export const lockEntrySchema = z.looseObject({
	id: name,
	on: name,
	through: name.exactOptional(),
	filter: storedFilter,
});

export { control as controlSchema, name as nameSchema, storedQuery as storedQuerySchema };

export const documentSchema = z.looseObject({
	specVersion: z.literal(1),
	meta: z.looseObject({ title: z.string().min(1), description: z.string().exactOptional() }),
	tabs: z
		.array(
			z.looseObject({
				id: name,
				title: z.string(),
				layout: z
					.array(
						z.looseObject({ widget: name, x: gridUnit, y: gridUnit, w: gridUnit, h: gridUnit }),
					)
					.readonly(),
			}),
		)
		.min(1)
		.readonly(),
	widgets: z.record(name, widgetSchema),
	controls: z.array(control).readonly(),
	scope: z.looseObject({
		bySource: z.record(name, storedFilter),
		dateRange: range.exactOptional(),
		timezone: name.exactOptional(),
		lock: z.array(lockEntrySchema).readonly().exactOptional(),
	}),
	ext: z.record(name, z.looseObject({ v: z.number() })).exactOptional(),
}) satisfies z.ZodType<Doc>;

export type ParsedDocument = { ok: true; doc: Doc } | { ok: false; issues: Issue[] };

/** Checks a document at the current spec version. Every problem is reported, with its path. */
export function parseDocument(input: unknown): ParsedDocument {
	const result = documentSchema.safeParse(withNullOpValues(input));
	if (result.success) return { ok: true, doc: result.data };
	return {
		ok: false,
		issues: result.error.issues.map((problem) => ({
			code: "DOCUMENT_INVALID",
			message: problem.message,
			path: problem.path.map((key) => (typeof key === "number" ? key : String(key))),
		})),
	};
}
