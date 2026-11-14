import { z } from "zod";
import {
	type DrillState,
	type DrillView,
	MAX_DRILL_STEPS,
	type PinnedExecution,
	type Selection,
} from "../query/drill/types";
import { picksSchema } from "./picks";
import { grain, name, primitive, wireQuerySchema } from "./query";

/** What a drill shows. */
export const drillViewSchema = z.union([
	z.strictObject({
		by: z.literal("breakdown"),
		member: name.exactOptional(),
		search: z.string().max(200).exactOptional(),
	}),
	z.strictObject({ by: z.literal("trend"), grain: grain.exactOptional() }),
	z.strictObject({ by: z.literal("items"), numerator: z.literal(true).exactOptional() }),
	z.strictObject({ by: z.literal("explanation") }),
]) satisfies z.ZodType<DrillView>;

const sealed = z.string().min(1).max(8000);

const origin = z.union([
	z.strictObject({
		kind: z.literal("dashboard"),
		dashboardId: name,
		widgetId: name,
		query: z.string().max(100).exactOptional(),
		picks: picksSchema,
		document: z
			.union([
				z.strictObject({ version: z.int().min(0) }),
				z.strictObject({ draft: z.literal(true) }),
			])
			.exactOptional(),
	}),
	z.strictObject({ kind: z.literal("query"), query: wireQuerySchema }),
]);

/** A drill as plain data: its origin, line, sealed execution and path, and the view open. */
export const drillStateSchema = z.strictObject({
	origin,
	entry: z
		.string()
		.regex(/^[mc][1-9]\d{0,2}$/u)
		.exactOptional(),
	execution: sealed,
	path: z.array(sealed).max(MAX_DRILL_STEPS).readonly(),
	view: drillViewSchema,
	views: z.array(drillViewSchema).max(MAX_DRILL_STEPS).readonly().exactOptional(),
}) satisfies z.ZodType<DrillState>;

const step = z.union([
	z.strictObject({
		group: z.array(z.strictObject({ member: name, value: primitive })).readonly(),
	}),
	z.strictObject({ bucket: z.strictObject({ member: name, from: z.string(), to: z.string() }) }),
	z.strictObject({
		other: z.strictObject({
			members: z.array(name).readonly(),
			kept: z.array(z.array(primitive).readonly()).readonly(),
		}),
	}),
]);

const cell = z.union([primitive, z.strictObject({ t: z.enum(["int", "decimal"]), v: z.string() })]);

/** What a sealed selection opens to, checked again after it opens. */
export const selectionSchema = z.strictObject({
	steps: z.array(step).readonly(),
	clicked: z.record(z.string(), cell).exactOptional(),
	previous: z.literal(true).exactOptional(),
}) satisfies z.ZodType<Selection>;

/** What a sealed execution opens to. */
export const pinnedSchema = z.strictObject({
	range: z.strictObject({ from: z.string(), to: z.string() }).exactOptional(),
	compare: z.strictObject({ from: z.string(), to: z.string() }).exactOptional(),
	calendar: z.strictObject({
		timezone: z.string(),
		weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]),
		fiscalYearStartMonth: z.int().min(1).max(12),
	}),
	version: z.int().min(0).exactOptional(),
}) satisfies z.ZodType<PinnedExecution>;
