import { z } from "zod";
import { DRILL_REASONS, type DrillReason } from "../error/codes";
import type { DrillAnswer } from "../types/drill-api";
import { bucketRange, cell, column, receipt, recordColumn, result } from "./answer-parts";
import { drillStateSchema } from "./drill";
import { grain, primitive } from "./query";

// The registry's own keys, each a `DrillReason`.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const reason = z.enum(Object.keys(DRILL_REASONS) as [DrillReason, ...DrillReason[]]);

const closed = z
	.array(z.looseObject({ row: z.int(), code: reason, reason: z.string() }))
	.exactOptional();

/** An answer sealed once, with the rows that do not open. */
const sealedAnswer = z.looseObject({ answer: z.string(), closed });

/** What an answer gives a client to drill with: its sealed execution and the answer sealed once. */
export const queryDrill = sealedAnswer
	.extend({
		execution: z.string(),
		withoutItems: z.array(z.string()).exactOptional(),
		series: sealedAnswer.extend({ first: z.array(z.int()) }).exactOptional(),
		previous: sealedAnswer.exactOptional(),
		whole: sealedAnswer.exactOptional(),
		previousWhole: sealedAnswer.exactOptional(),
		code: reason.exactOptional(),
		reason: z.string().exactOptional(),
	})
	.exactOptional();

const can = z.union([
	z.looseObject({ ok: z.literal(true) }),
	z.looseObject({ ok: z.literal(false), code: reason, reason: z.string() }),
]);

const field = z.looseObject({
	id: z.string(),
	label: z.string(),
	single: z.literal(true).exactOptional(),
});
const range = z.looseObject({ from: z.string(), to: z.string() });

const summary = z.looseObject({
	value: cell,
	clicked: cell.exactOptional(),
	itemCount: cell.exactOptional(),
	semantics: z.enum(["rows", "non-null", "distinct", "ratio", "expression"]),
	counted: z.literal(true).exactOptional(),
	conditional: z.literal(true).exactOptional(),
	share: z
		.looseObject({ value: z.number(), of: z.enum(["parent", "tile"]), total: cell.exactOptional() })
		.exactOptional(),
	rows: cell.exactOptional(),
	operand: z.string().exactOptional(),
	can: z.looseObject({ breakdown: can, trend: can, items: can, explanation: can }),
	offered: z.array(field),
	receipt,
	column: column.exactOptional(),
	noun: z.looseObject({ one: z.string(), other: z.string() }).exactOptional(),
	range: range.exactOptional(),
	followingRange: range.exactOptional(),
	previous: z.literal(true).exactOptional(),
	foreign: z.literal(true).exactOptional(),
	omitted: z.literal(true).exactOptional(),
});

const grouped = z.looseObject({
	by: z.enum(["breakdown", "trend"]),
	answer: result.extend({ unreadable: z.literal(true).exactOptional() }),
	drill: sealedAnswer,
	offered: z.array(field),
	member: z.string().exactOptional(),
	grain: grain.exactOptional(),
	range: range.exactOptional(),
	grains: z.array(grain).exactOptional(),
	throughNow: z.boolean().exactOptional(),
	rankedBy: z.string().exactOptional(),
	change: z.literal(true).exactOptional(),
	searchable: z.literal(true).exactOptional(),
	search: z.string().exactOptional(),
});

const items = z.looseObject({
	by: z.literal("items"),
	source: z.string(),
	columns: z.array(
		recordColumn.extend({
			format: z
				.looseObject({ unit: z.string().exactOptional(), minor: z.literal(true).exactOptional() })
				.exactOptional(),
			unit: z.string().exactOptional(),
			labels: z.record(z.string(), z.string()).exactOptional(),
		}),
	),
	items: z.array(
		z.looseObject({
			source: z.string(),
			id: z.string(),
			key: z.record(z.string(), primitive).exactOptional(),
			values: z.record(z.string(), cell),
			link: z.string().exactOptional(),
		}),
	),
	next: z.string().exactOptional(),
	value: z.string().exactOptional(),
	sort: z.enum(["records", "value", "count"]),
	sorted: z
		.looseObject({ member: z.string(), dir: z.enum(["asc", "desc"]), time: z.boolean() })
		.exactOptional(),
	fixed: z.array(z.string()).exactOptional(),
	percentile: z.number().exactOptional(),
	truncated: z.literal(true).exactOptional(),
	can: z
		.looseObject({
			search: z.literal(true).exactOptional(),
			sort: z
				.array(z.looseObject({ member: z.string(), dirs: z.array(z.enum(["asc", "desc"])) }))
				.exactOptional(),
		})
		.exactOptional(),
	title: z.string().exactOptional(),
	badge: z
		.looseObject({
			member: z.string(),
			tones: z
				.record(z.string(), z.enum(["positive", "negative", "warning", "neutral"]))
				.exactOptional(),
		})
		.exactOptional(),
	numerator: z
		.looseObject({
			label: z.string(),
			count: cell.exactOptional(),
			flag: z.string().exactOptional(),
			only: z.literal(true).exactOptional(),
			unmarked: z.literal(true).exactOptional(),
		})
		.exactOptional(),
});

const explanation = z.looseObject({
	by: z.literal("explanation"),
	operands: z.array(
		z.looseObject({
			entry: z.string(),
			scope: z.enum(["row", "total", "bucket", "previous"]),
			label: z.string(),
			value: cell,
			column: column.exactOptional(),
			state: drillStateSchema.exactOptional(),
			can,
		}),
	),
});

const crumbPart = z.looseObject({
	label: z.string(),
	value: cell,
	kind: z.enum(["group", "time", "other", "total", "search"]).exactOptional(),
	grain: grain.exactOptional(),
	bucket: bucketRange.exactOptional(),
	previous: z.literal(true).exactOptional(),
	instant: z.literal(true).exactOptional(),
});
const crumb = crumbPart.extend({ parts: z.array(crumbPart).exactOptional() });

const comparison = z.looseObject({
	by: z.literal("comparison"),
	drill: sealedAnswer,
	thenBy: field.exactOptional(),
	omitted: z.literal(true).exactOptional(),
});

/** A drill's answer: its summary, breadcrumbs, normalized state and view. */
export const drillAnswerSchema = z.looseObject({
	summary: summary.exactOptional(),
	path: z.array(crumb),
	state: drillStateSchema,
	view: z.union([
		grouped,
		items,
		explanation,
		comparison.extend({ foreign: z.never().exactOptional(), answer: grouped.shape.answer }),
		comparison.extend({
			foreign: z.literal(true),
			answer: grouped.shape.answer.extend({
				receipt: receipt.extend({
					queryHash: z.never().exactOptional(),
					filter: z.never().exactOptional(),
				}),
			}),
		}),
	]),
}) satisfies z.ZodType<DrillAnswer>;
