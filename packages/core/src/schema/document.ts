import { z } from "zod";
import { DESCRIPTION_MOST } from "../document/layout";
import { type Doc, firstTab } from "../document/types";
import type { StoredFilter } from "../query/filter";
import type { Control, StoredFormulaNode, StoredQuery } from "../query/types";
import { writtenQuery } from "../query/written";
import type { Issue } from "../types/primitives";
import { withNullOpValues } from "./null-ops";
import { grain, name, op, params, primitive, range, time, viewerRef } from "./query";
import { either, map, open, pathOf, strict } from "./strict";

// Documents. Every node of a stored filter has an id, and every query entry has one, so edits
// and merges address them by id, never by position. A widget's query may be written without
// them (`writtenQuery`): each is filled in as the query is read, so what is stored has them
// all. Every object is `strict` at every level: a key the document does not have (a `lock` one
// level too high, `quries`) is refused with the key it most likely meant, so a misplaced lock
// cannot leave a dashboard unlocked. Only a widget's display options and a plugin's `ext` data
// are open: they are someone else's to check.

const nodeId = { id: name };

const storedFilter: z.ZodType<StoredFilter> = z.lazy(() =>
	either([
		strict({ ...nodeId, all: z.array(storedFilter).readonly() }),
		strict({ ...nodeId, any: z.array(storedFilter).readonly() }),
		strict({ ...nodeId, not: storedFilter }),
		strict({ ...nodeId, member: name, op, values: z.array(primitive).readonly() }),
		strict({ ...nodeId, member: name, op, viewer: viewerRef }),
		strict({ ...nodeId, some: strict({ join: name, where: storedFilter }) }),
		strict({ ...nodeId, none: strict({ join: name, where: storedFilter }) }),
	]),
);

const storedFormula: z.ZodType<StoredFormulaNode> = z.lazy(() =>
	either([
		strict({ ref: name, of: z.enum(["total", "bucket", "previous"]).exactOptional() }),
		strict({ lit: z.number() }),
		strict({
			op: z.enum(["+", "-", "*", "/"]),
			args: z.tuple([storedFormula, storedFormula]).readonly(),
		}),
		strict({ op: z.literal("abs"), args: z.tuple([storedFormula]).readonly() }),
	]),
);

const storedQueryShape = strict({
	kind: z.literal("aggregate"),
	source: name,
	measures: z
		.array(
			strict({
				id: name,
				measure: name,
				filter: storedFilter.exactOptional(),
				label: name.exactOptional(),
				params: params.exactOptional(),
				places: z.number().int().min(0).max(6).exactOptional(),
				durationUnit: z.enum(["day", "hour", "minute", "second"]).exactOptional(),
			}),
		)
		.readonly(),
	dimensions: z
		.array(
			strict({
				id: name,
				member: name,
				label: name.exactOptional(),
				params: params.exactOptional(),
				limit: z.number().int().min(1).max(1000).exactOptional(),
				other: z.boolean().exactOptional(),
				rankBy: strict({ by: name, dir: z.enum(["asc", "desc"]) }).exactOptional(),
			}),
		)
		.readonly()
		.exactOptional(),
	time: time.exactOptional(),
	filters: storedFilter.exactOptional(),
	calc: z
		.array(
			strict({
				id: name,
				formula: storedFormula,
				format: z.enum(["number", "percent", "currency", "duration"]).exactOptional(),
				label: z.string().min(1).max(200).exactOptional(),
				better: z.enum(["higher", "lower"]).exactOptional(),
				readsAs: name.exactOptional(),
				typedFor: name.exactOptional(),
				places: z.number().int().min(0).max(6).exactOptional(),
				durationUnit: z.enum(["day", "hour", "minute", "second"]).exactOptional(),
			}),
		)
		.readonly()
		.exactOptional(),
	order: z
		.array(strict({ id: name, by: name, dir: z.enum(["asc", "desc"]) }))
		.readonly()
		.exactOptional(),
	limit: z.number().int().min(0).max(10_000).exactOptional(),
	other: z.boolean().exactOptional(),
	total: z.boolean().exactOptional(),
	fill: z.enum(["zero", "none"]).exactOptional(),
	params: params.exactOptional(),
}) satisfies z.ZodType<StoredQuery>;

/**
 * A widget's query: read as it may be written (its kind, its ids and a list of filters filled
 * in by `writtenQuery`), then held to the stored shape, where every one of them is required.
 */
const storedQuery = z.preprocess(writtenQuery, storedQueryShape);

const control: z.ZodType<Control> = z.discriminatedUnion("kind", [
	strict({
		id: name,
		label: z.string(),
		kind: z.literal("filter"),
		member: name,
		also: z.array(name).readonly().exactOptional(),
		ops: z.array(op).readonly(),
		values: z.union([z.literal("lookup"), z.array(primitive).readonly()]).exactOptional(),
		multi: z.boolean(),
	}),
	strict({
		id: name,
		label: z.string(),
		kind: z.literal("date_range"),
		min: range.exactOptional(),
		max: range.exactOptional(),
		presets: z
			.array(
				strict({
					last: z.number().int().min(1).max(1000),
					unit: grain,
					includeCurrent: z.boolean().default(false),
				}),
			)
			.readonly(),
	}),
	strict({ id: name, label: z.string(), kind: z.literal("filters") }),
]);

const gridUnit = z.number().int().min(0).max(10_000);

/** A widget's place on its tab, in grid units, and the row it shares when its place cannot say. */
const place = { x: gridUnit, y: gridUnit, w: gridUnit, h: gridUnit, row: name.exactOptional() };
export const placeSchema = strict(place);
export const layoutItemSchema = strict({ widget: name, ...place });

/**
 * A renderer's options, with the one that changes the answer typed. Open: the others are the
 * renderer's, checked against it (`documentDisplayIssues`), not here.
 */
export const displaySchema = open({
	keepDateRange: z.boolean().exactOptional(),
	keepFilters: z.boolean().exactOptional(),
});

/** A plugin's data on a document: its version, and the rest the plugin's own. Open, as display is. */
export const extEntrySchema = open({ v: z.number() });

export const widgetSchema = strict({
	kind: name,
	title: z.string(),
	description: z.string().max(DESCRIPTION_MOST).exactOptional(),
	queries: map(storedQuery),
	display: displaySchema.exactOptional(),
});

export const lockEntrySchema = strict({
	id: name,
	on: name,
	through: name.exactOptional(),
	filter: storedFilter,
});

export {
	control as controlSchema,
	name as nameSchema,
	storedFilter as storedFilterSchema,
	storedQuery as storedQuerySchema,
};

// What has one obvious default may be left out of a document, and is filled in as it is read:
// the current spec version, one tab (its widgets placed in order when the layout is repaired),
// no controls and no scope. A stored document has them all, and reads as it was.
export const documentSchema = strict({
	specVersion: z.literal(1).default(1),
	meta: strict({ title: z.string().min(1), description: z.string().exactOptional() }),
	tabs: z
		.array(
			strict({
				id: name,
				title: z.string(),
				layout: z.array(layoutItemSchema).readonly(),
			}),
		)
		.min(1)
		.readonly()
		.default(() => [firstTab()]),
	widgets: map(widgetSchema),
	controls: z.array(control).readonly().default([]),
	scope: strict({
		bySource: map(storedFilter).default({}),
		dateRange: range.exactOptional(),
		timezone: name.exactOptional(),
		lock: z.array(lockEntrySchema).readonly().exactOptional(),
	}).default({ bySource: {} }),
	ext: map(extEntrySchema).exactOptional(),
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
			path: pathOf(problem),
		})),
	};
}
