import { z } from "zod";
import {
	CATALOG_ISSUES,
	DOCUMENT_REFUSALS,
	type IssueCode,
	MODEL_ISSUES,
	RESULT_WARNINGS,
} from "../error/codes";
import type { BoundFilter } from "../query/filter";
import type { Cell } from "../query/types";
import type { RecordColumn, Result, ResultCell, ResultColumn } from "../result/types";
import type {
	CoreContract,
	DashboardListResponse,
	DashboardResponse,
	MetaMember,
	MetaResponse,
	PublishResponse,
	QueryAnswer,
	RecordsResponse,
	TileLine,
	ValuesResponse,
} from "../types/api";
import type { Issue } from "../types/primitives";
import type { Draft, VersionEntry } from "../types/store";
import { documentSchema } from "./document";
import { grain, op, primitive } from "./query";

/**
 * The schemas of the server's answers, one per endpoint of `CoreContract`. A client that is
 * given them checks every answer before it reads it, so nothing it reads is assumed. Each is
 * loose, so a field a newer server adds is kept rather than refused; a server from another
 * release is caught first by the contract fingerprint.
 */

/** Every code an `Issue` can carry, checked by membership: an unknown code is refused. */
const knownCodes = new Set<string>([
	...Object.keys(MODEL_ISSUES),
	...Object.keys(CATALOG_ISSUES),
	...Object.keys(DOCUMENT_REFUSALS),
	...Object.keys(RESULT_WARNINGS),
	"QUERY_INVALID",
]);
const issueCode = z.custom<IssueCode>((v) => typeof v === "string" && knownCodes.has(v));

const issue = z.looseObject({
	code: issueCode,
	message: z.string(),
	path: z.array(z.union([z.string(), z.number()])).readonly(),
}) satisfies z.ZodType<Issue>;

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

const draft = z.looseObject({
	dashboardId: z.string(),
	authorId: z.string(),
	generation: z.number(),
	revision: z.number(),
	baseVersion: z.number(),
	doc: documentSchema,
}) satisfies z.ZodType<Draft>;

const published = z.looseObject({
	dashboardId: z.string(),
	version: z.number(),
	replayedOn: z.number().exactOptional(),
}) satisfies z.ZodType<PublishResponse>;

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
	next: z.number().exactOptional(),
}) satisfies z.ZodType<RecordsResponse>;

const versionEntry = z.looseObject({
	version: z.number(),
	author: z
		.looseObject({ id: z.string(), kind: z.enum(["user", "agent"]).exactOptional() })
		.exactOptional(),
	createdAt: z.string(),
	basedOn: z.number().exactOptional(),
	restoredFrom: z.number().exactOptional(),
}) satisfies z.ZodType<VersionEntry>;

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
	"/meta/values": values,
	"/dashboards/list": list,
	"/dashboards/get": dashboard,
	"/dashboards/control-values": values,
	"/dashboards/records": records,
	"/query/run": queryAnswer,
	"/dashboards/draft/start": draft,
	"/dashboards/new": draft,
	"/dashboards/draft/apply": z.looseObject({
		draft,
		acknowledged: z.array(z.string()).readonly(),
	}),
	"/dashboards/draft/publish": published,
	"/dashboards/draft/discard": z.looseObject({ discarded: z.literal(true), removed: z.boolean() }),
	"/dashboards/versions": z.looseObject({ versions: z.array(versionEntry) }),
	"/dashboards/restore": published,
} satisfies { [P in keyof CoreContract]: z.ZodType<CoreContract[P]["answer"]> };

export type AnswerSchemas = typeof answerSchemas;
