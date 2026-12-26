import { z } from "zod";
import type { Slice } from "../local/slice";
import { UNFITS } from "../local/unfit";
import type { Model } from "../model/types";
import type {
	CoreContract,
	DashboardListResponse,
	DashboardResponse,
	MetaMember,
	MetaResponse,
	OpenLine,
	QueryAnswer,
	RecordsResponse,
	SlicesResponse,
	TileLine,
	ValuesResponse,
} from "../types/api";
import { cell, column, receipt, recordColumn, resolvedRange, result } from "./answer-parts";
import { documentSchema } from "./document";
import { drillAnswerSchema, queryDrill } from "./drill-answers";
import { editingAnswers } from "./editing";
import { picksSchema } from "./picks";
import { primitive, wireFilterSchema } from "./query";

/**
 * The schemas of the server's answers, one per endpoint of `CoreContract`. A client that is
 * given them checks every answer before it reads it, so nothing it reads is assumed. Each is
 * loose, so a field a newer server adds is kept rather than refused; a server from another
 * release is caught first by the contract fingerprint.
 */

const queryAnswer = result.extend({
	unreadable: z.literal(true).exactOptional(),
	drill: queryDrill,
}) satisfies z.ZodType<QueryAnswer>;

const values = z.looseObject({
	values: z.array(primitive),
	more: z.boolean(),
	labels: z.record(z.string(), z.string()).readonly().exactOptional(),
}) satisfies z.ZodType<ValuesResponse>;

const metaMember = z.looseObject({
	id: z.string(),
	label: z.string(),
	type: z.enum(["string", "number", "boolean", "time", "int", "decimal"]),
	values: z.union([z.array(primitive).readonly(), z.literal("lookup")]).exactOptional(),
	aliases: z.array(z.string()).readonly().exactOptional(),
	aggregate: z.string().exactOptional(),
	unit: z.string().exactOptional(),
	quantity: z.looseObject({ label: z.string(), statistic: z.string() }).exactOptional(),
	labelled: z.literal(true).exactOptional(),
	drill: z.literal(false).exactOptional(),
	total: z.literal(false).exactOptional(),
	params: z
		.record(z.string(), z.enum(["string", "number", "boolean"]))
		.readonly()
		.exactOptional(),
}) satisfies z.ZodType<MetaMember>;

const meta = z.looseObject({
	sources: z.array(
		z.looseObject({
			name: z.string(),
			label: z.string(),
			description: z.string().exactOptional(),
			defaultTime: z.string().exactOptional(),
			measures: z.array(metaMember),
			dimensions: z.array(metaMember),
			joins: z.array(z.looseObject({ name: z.string(), label: z.string(), source: z.string() })),
			// No longer sent: kept, so a client and a server of one contract still read each other.
			other: z.literal(false).exactOptional(),
		}),
	),
}) satisfies z.ZodType<MetaResponse>;

const dashboard = z.looseObject({
	id: z.string(),
	version: z.number(),
	document: documentSchema,
	shown: documentSchema.exactOptional(),
	can: z.looseObject({ edit: z.boolean(), manage: z.boolean() }),
	unpublished: z.literal(true).exactOptional(),
	hasDraft: z.literal(true).exactOptional(),
	tilesAfter: z.literal(true).exactOptional(),
}) satisfies z.ZodType<DashboardResponse>;

const list = z.looseObject({
	dashboards: z.array(
		z.looseObject({
			id: z.string(),
			title: z.string(),
			description: z.string().exactOptional(),
			version: z.number(),
			unpublished: z.literal(true).exactOptional(),
		}),
	),
	can: z.looseObject({ create: z.boolean() }),
}) satisfies z.ZodType<DashboardListResponse>;

const records = z.looseObject({
	columns: z.array(recordColumn),
	rows: z.array(z.array(cell)),
	next: z.string().exactOptional(),
}) satisfies z.ZodType<RecordsResponse>;

const apiError = z.looseObject({ code: z.string(), message: z.string() });

const slice = z.looseObject({
	source: z.string(),
	clock: z.string(),
	filters: wireFilterSchema.exactOptional(),
	fields: z.array(z.string()).readonly(),
	columns: z
		.array(z.looseObject({ measure: z.string(), filter: wireFilterSchema.exactOptional() }))
		.readonly(),
	range: resolvedRange,
}) satisfies z.ZodType<Slice>;

/** A model's shape only: the local engine checks each member it reads, and refuses the rest. */
const model = z.custom<Model>(
	(v) => {
		if (typeof v !== "object" || v === null || !("sources" in v)) return false;
		const { sources } = v;
		return typeof sources === "object" && sources !== null && !Array.isArray(sources);
	},
	{ error: "A model has sources." },
);

const slices = z.looseObject({
	slices: z
		.array(
			z.union([
				z.looseObject({
					slice,
					rows: z.array(z.array(cell).readonly()).readonly(),
					labels: z.record(z.string(), z.record(z.string(), z.string()).readonly()).readonly(),
					receipt,
				}),
				z.looseObject({ slice, error: apiError }),
			]),
		)
		.readonly(),
	tiles: z
		.array(
			z.union([
				z.looseObject({
					widgetId: z.string(),
					slice: z.int().min(0),
					columns: z.array(column).readonly(),
					unheld: z.array(z.string()).readonly().exactOptional(),
					drills: z.literal(false).exactOptional(),
				}),
				z.looseObject({
					widgetId: z.string(),
					unfit: z.enum(UNFITS),
					picked: z.literal(true).exactOptional(),
				}),
			]),
		)
		.readonly(),
	model,
	calendar: receipt.shape.calendar,
	now: z.string(),
	policy: z
		.looseObject({
			optOutDrops: z
				.array(z.enum(["dashboard", "viewer"]))
				.readonly()
				.exactOptional(),
			datePrecedence: z
				.array(z.enum(["widget_keep", "viewer", "scope", "query"]))
				.readonly()
				.exactOptional(),
			unfit: z.enum(["refuse", "drop_and_report"]).exactOptional(),
		})
		.exactOptional(),
	maxRows: z.int().min(1),
	filterable: z.array(z.string()).readonly(),
}) satisfies z.ZodType<SlicesResponse>;

/** One line of a tiles stream: a tile's answer or refusal, by its place in the request; then done. */
export const tileLineSchema = z.union([
	z.looseObject({
		i: z.number(),
		ok: z.literal(true),
		result: result.extend({
			widgetId: z.string(),
			unreadable: z.literal(true).exactOptional(),
			drill: queryDrill,
		}),
	}),
	z.looseObject({ i: z.number(), ok: z.literal(false), error: apiError }),
	z.looseObject({ done: z.literal(true) }),
]) satisfies z.ZodType<TileLine>;

/** One line of an opening: what was opened, what was asked for beside it, or a tile's line. */
export const openLineSchema = z.union([
	z.looseObject({
		opened: z.looseObject({
			context: z.string().nullable(),
			picks: picksSchema,
			tiles: z
				.array(z.looseObject({ widgetId: z.string(), query: z.string().exactOptional() }))
				.readonly(),
			dashboard,
		}),
	}),
	z.looseObject({ beside: z.string(), ok: z.literal(true), result: z.unknown() }),
	z.looseObject({ beside: z.string(), ok: z.literal(false), error: apiError }),
	tileLineSchema,
]) satisfies z.ZodType<OpenLine>;

/** Every answer of `CoreContract`, by path. */
export const answerSchemas = {
	"/meta": meta,
	"/meta/schemas": z.looseObject({
		rendererKinds: z.array(z.string()).readonly().exactOptional(),
		command: z.record(z.string(), z.unknown()),
		query: z.record(z.string(), z.unknown()),
		picks: z.record(z.string(), z.unknown()),
		display: z.record(z.string(), z.record(z.string(), z.unknown())),
		bodies: z.record(z.string(), z.record(z.string(), z.unknown())),
	}),
	"/meta/values": values,
	"/dashboards/list": list,
	"/dashboards/get": dashboard,
	"/dashboards/control-values": values,
	"/dashboards/records": records,
	"/dashboards/slices": slices,
	"/dashboards/drill": drillAnswerSchema,
	"/query/run": queryAnswer,
	"/query/drill": drillAnswerSchema,
	...editingAnswers,
} satisfies { [P in keyof CoreContract]: z.ZodType<CoreContract[P]["answer"]> };

export type AnswerSchemas = typeof answerSchemas;
