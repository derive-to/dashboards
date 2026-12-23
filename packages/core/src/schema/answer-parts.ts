import { z } from "zod";
import type { BoundFilter } from "../query/filter";
import type { Cell } from "../query/types";
import type { RecordColumn, Result, ResultCell, ResultColumn, TimeAxis } from "../result/types";
import { issue } from "./issue";
import { grain, op, primitive } from "./query";

// The parts every answer is made of: cells, columns, a receipt, a result, a records column.

export const cell = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.null(),
	z.looseObject({ t: z.enum(["int", "decimal"]), v: z.string() }),
]) satisfies z.ZodType<Cell>;

const resultCell = z.union([
	cell,
	z.looseObject({ mark: z.enum(["other", "all"]) }),
]) satisfies z.ZodType<ResultCell>;
const rows = z.array(z.array(resultCell).readonly()).readonly();

const columnType = z.enum(["string", "number", "boolean", "time", "int", "decimal", "float"]);
export const column = z.looseObject({
	id: z.string(),
	role: z.enum(["time", "dimension", "measure", "calc"]),
	label: z.string(),
	type: columnType,
	unit: z.string().exactOptional(),
	member: z.string().exactOptional(),
	grain: grain.exactOptional(),
	values: z.array(z.string()).readonly().exactOptional(),
	everyValue: z.literal(true).exactOptional(),
	labels: z.record(z.string(), z.string()).readonly().exactOptional(),
	format: z.enum(["number", "percent", "currency", "duration"]).exactOptional(),
	signed: z.literal(true).exactOptional(),
	better: z.enum(["higher", "lower"]).exactOptional(),
	fraction: z.literal(true).exactOptional(),
	additive: z.boolean().exactOptional(),
}) satisfies z.ZodType<ResultColumn>;

export const resolvedRange = z.looseObject({ from: z.string(), to: z.string() });

/** A time bucket's range, and the end a range leaves out of it, if any. */
export const bucketRange = resolvedRange.extend({
	partial: z.enum(["start", "end", "both"]).exactOptional(),
});

const timeAxis = z.looseObject({
	grain,
	buckets: z.array(bucketRange.extend({ label: z.string() })).readonly(),
}) satisfies z.ZodType<TimeAxis>;

const boundFilter: z.ZodType<BoundFilter> = z.lazy(() =>
	z.union([
		z.looseObject({ all: z.array(boundFilter).readonly() }),
		z.looseObject({ any: z.array(boundFilter).readonly() }),
		z.looseObject({ not: boundFilter }),
		z.looseObject({ member: z.string(), op, values: z.array(primitive).readonly() }),
		z.looseObject({ some: z.looseObject({ join: z.string(), where: boundFilter }) }),
		z.looseObject({ none: z.looseObject({ join: z.string(), where: boundFilter }) }),
	]),
);

export const receipt = z.looseObject({
	queryHash: z.string(),
	provider: z.string(),
	trust: z.enum(["builtin", "external"]),
	sources: z.array(z.string()).readonly(),
	answeredBy: z.string(),
	cache: z.enum(["hit", "stale", "miss", "off"]),
	range: resolvedRange.exactOptional(),
	calendar: z.looseObject({
		timezone: z.string(),
		weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]),
		fiscalYearStartMonth: z.number(),
	}),
	dataThrough: z.string(),
	computedAt: z.string(),
	consistency: z.enum(["snapshot", "statement", "mixed"]),
	durationMs: z.number(),
	rowsReturned: z.number(),
	filter: boundFilter,
	coverage: z.looseObject({
		applied: z.array(z.string()).readonly(),
		dropped: z.array(z.string()).readonly(),
	}),
	warnings: z.array(issue).readonly(),
});

export const result = z.looseObject({
	rows,
	columns: z.array(column).readonly(),
	time: timeAxis.exactOptional(),
	whole: z.looseObject({ rows }).exactOptional(),
	compare: z
		.looseObject({
			rows,
			range: resolvedRange,
			time: timeAxis.exactOptional(),
			whole: z.looseObject({ rows }).exactOptional(),
		})
		.exactOptional(),
	status: z.enum(["complete", "truncated", "partial"]),
	receipt,
}) satisfies z.ZodType<Result>;

export const recordColumn = z.looseObject({
	member: z.string(),
	label: z.string(),
	type: columnType,
}) satisfies z.ZodType<RecordColumn>;
