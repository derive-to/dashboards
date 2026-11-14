import { z } from "zod";
import type { DrillAnswer } from "../types/drill-api";
import { cell, column, receipt, recordColumn, result } from "./answer-parts";
import { drillStateSchema } from "./drill";
import { grain, primitive } from "./query";

/** What an answer gives a client to drill with: its sealed execution and a selection per row. */
export const queryDrill = z
	.looseObject({
		execution: z.string(),
		selections: z.array(z.string().nullable()),
		previous: z.array(z.string().nullable()).exactOptional(),
		reason: z.string().exactOptional(),
	})
	.exactOptional();

const can = z.union([
	z.looseObject({ ok: z.literal(true) }),
	z.looseObject({ ok: z.literal(false), reason: z.string() }),
]);

const summary = z.looseObject({
	value: cell,
	clicked: cell.exactOptional(),
	itemCount: cell.exactOptional(),
	semantics: z.enum(["rows", "non-null", "distinct", "ratio", "expression"]),
	share: z.looseObject({ value: z.number(), of: z.enum(["parent", "tile"]) }).exactOptional(),
	can: z.looseObject({ breakdown: can, trend: can, items: can, explanation: can }),
	receipt,
	column: column.exactOptional(),
	noun: z.looseObject({ one: z.string(), other: z.string() }).exactOptional(),
});

const grouped = z.looseObject({
	by: z.enum(["breakdown", "trend"]),
	answer: result.extend({ unreadable: z.literal(true).exactOptional() }),
	selections: z.array(z.string().nullable()),
	offered: z.array(z.looseObject({ id: z.string(), label: z.string() })),
	member: z.string().exactOptional(),
	grain: grain.exactOptional(),
	change: z.literal(true).exactOptional(),
	searchable: z.literal(true).exactOptional(),
	search: z.string().exactOptional(),
});

const items = z.looseObject({
	by: z.literal("items"),
	source: z.string(),
	columns: z.array(recordColumn),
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
		})
		.exactOptional(),
});

const explanation = z.looseObject({
	by: z.literal("explanation"),
	operands: z.array(z.looseObject({ entry: z.string(), label: z.string(), value: cell })),
});

/** A drill's answer: its summary, breadcrumbs, normalized state and view. */
export const drillAnswerSchema = z.looseObject({
	summary,
	path: z.array(
		z.looseObject({
			label: z.string(),
			value: cell,
			kind: z.enum(["group", "time", "other", "total"]).exactOptional(),
		}),
	),
	state: drillStateSchema,
	view: z.union([grouped, items, explanation]),
}) satisfies z.ZodType<DrillAnswer>;
