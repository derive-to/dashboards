import { z } from "zod";
import type { BoundFilter } from "../query/filter";
import type { Cell } from "../query/types";
import type { RecordColumn, Result, ResultCell, ResultColumn } from "../result/types";
import type {
	CoreContract,
	DashboardListResponse,
	DashboardResponse,
	MetaMember,
	MetaResponse,
	QueryAnswer,
	RecordsResponse,
	TileLine,
	ValuesResponse,
} from "../types/api";
import type { DrillAnswer } from "../types/drill-api";
import { documentSchema } from "./document";
import { editingAnswers } from "./editing";
import { issue } from "./issue";
import { grain, op, primitive } from "./query";

/**
 * The schemas of the server's answers, one per endpoint of `CoreContract`. A client that is
 * given them checks every answer before it reads it, so nothing it reads is assumed. Each is
 * loose, so a field a newer server adds is kept rather than refused; a server from another
 * release is caught first by the contract fingerprint.
 */

const cell = z.union([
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
const column = z.looseObject({
	id: z.string(),
	label: z.string(),
	type: columnType,
	unit: z.string().exactOptional(),
	member: z.string().exactOptional(),
	grain: grain.exactOptional(),
	format: z.enum(["number", "percent", "currency", "duration"]).exactOptional(),
	signed: z.literal(true).exactOptional(),
}) satisfies z.ZodType<ResultColumn>;

const resolvedRange = z.looseObject({ from: z.string(), to: z.string() });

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

const receipt = z.looseObject({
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

const result = z.looseObject({
	rows,
	columns: z.array(column).readonly(),
	compare: z.looseObject({ rows, range: resolvedRange }).exactOptional(),
	status: z.enum(["complete", "truncated"]),
	receipt,
}) satisfies z.ZodType<Result>;

const queryAnswer = result.extend({
	unreadable: z.literal(true).exactOptional(),
}) satisfies z.ZodType<QueryAnswer>;

const values = z.looseObject({
	values: z.array(primitive),
	more: z.boolean(),
}) satisfies z.ZodType<ValuesResponse>;

const metaMember = z.looseObject({
	id: z.string(),
	label: z.string(),
	type: z.enum(["string", "number", "boolean", "time", "int", "decimal"]),
	values: z.union([z.array(primitive).readonly(), z.literal("lookup")]).exactOptional(),
	aggregate: z.string().exactOptional(),
	unit: z.string().exactOptional(),
}) satisfies z.ZodType<MetaMember>;

const meta = z.looseObject({
	sources: z.array(
		z.looseObject({
			name: z.string(),
			label: z.string(),
			measures: z.array(metaMember),
			dimensions: z.array(metaMember),
			joins: z.array(z.looseObject({ name: z.string(), label: z.string(), source: z.string() })),
		}),
	),
}) satisfies z.ZodType<MetaResponse>;

const dashboard = z.looseObject({
	id: z.string(),
	version: z.number(),
	document: documentSchema,
	can: z.looseObject({ edit: z.boolean(), manage: z.boolean() }),
	unpublished: z.literal(true).exactOptional(),
	hasDraft: z.literal(true).exactOptional(),
}) satisfies z.ZodType<DashboardResponse>;

const list = z.looseObject({
	dashboards: z.array(
		z.looseObject({
			id: z.string(),
			title: z.string(),
			version: z.number(),
			unpublished: z.literal(true).exactOptional(),
		}),
	),
	can: z.looseObject({ create: z.boolean() }),
}) satisfies z.ZodType<DashboardListResponse>;

const recordColumn = z.looseObject({
	member: z.string(),
	label: z.string(),
	type: columnType,
}) satisfies z.ZodType<RecordColumn>;

const records = z.looseObject({
	columns: z.array(recordColumn),
	rows: z.array(z.array(cell)),
	next: z.string().exactOptional(),
}) satisfies z.ZodType<RecordsResponse>;

/** A drill's Breakdown or Over time, or a page of its items. */
const drillAnswer = z.union([
	result.extend({
		by: z.enum(["breakdown", "trend"]),
		unreadable: z.literal(true).exactOptional(),
		count: cell,
		share: z.number().exactOptional(),
		offered: z.array(z.looseObject({ id: z.string(), label: z.string() })),
		member: z.string().exactOptional(),
		grain: grain.exactOptional(),
		itemsOff: z.enum(["distinct", "formula"]).exactOptional(),
	}),
	z.looseObject({
		by: z.literal("items"),
		source: z.string(),
		columns: z.array(recordColumn),
		items: z.array(
			z.looseObject({
				source: z.string(),
				key: z.record(z.string(), primitive),
				values: z.record(z.string(), cell),
			}),
		),
		next: z.string().exactOptional(),
		count: z.number().exactOptional(),
	}),
]) satisfies z.ZodType<DrillAnswer>;

const apiError = z.looseObject({ code: z.string(), message: z.string() });

/** One line of a tiles stream: a tile's answer or refusal, by its place in the request; then done. */
export const tileLineSchema = z.union([
	z.looseObject({
		i: z.number(),
		ok: z.literal(true),
		result: result.extend({
			widgetId: z.string(),
			unreadable: z.literal(true).exactOptional(),
		}),
	}),
	z.looseObject({ i: z.number(), ok: z.literal(false), error: apiError }),
	z.looseObject({ done: z.literal(true) }),
]) satisfies z.ZodType<TileLine>;

/** Every answer of `CoreContract`, by path. */
export const answerSchemas = {
	"/meta": meta,
	"/meta/schemas": z.looseObject({
		command: z.record(z.string(), z.unknown()),
		query: z.record(z.string(), z.unknown()),
		picks: z.record(z.string(), z.unknown()),
		bodies: z.record(z.string(), z.record(z.string(), z.unknown())),
	}),
	"/meta/values": values,
	"/dashboards/list": list,
	"/dashboards/get": dashboard,
	"/dashboards/control-values": values,
	"/dashboards/records": records,
	"/dashboards/drill": drillAnswer,
	"/query/run": queryAnswer,
	"/query/drill": drillAnswer,
	...editingAnswers,
} satisfies { [P in keyof CoreContract]: z.ZodType<CoreContract[P]["answer"]> };

export type AnswerSchemas = typeof answerSchemas;
